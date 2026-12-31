import type { MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  StagerowActivity,
  StagerowBoard,
  StagerowPlan,
  StagerowRun,
  StagerowTask,
  StagerowTaskId,
  StagerowTaskRun,
  StagerowTokenUsage,
  StagerowVersion,
} from "@t3tools/contracts/stagerow";
import { STAGEROW_FIRST_VERSION } from "@t3tools/contracts/stagerow";
import { DEFAULT_RUNTIME_MODE } from "@t3tools/contracts/providerPolicy";

/**
 * Board changes as pure functions of the board. The controller saves each result with a
 * compare-and-swap and may replay a change on a newer board, so every change checks the state it
 * expects and returns the same board when it no longer applies.
 */
export type BoardChange = (board: StagerowBoard) => StagerowBoard;

export type StagerowTaskStatus =
  | "queued"
  | "waiting"
  | "running"
  | "awaiting_approval"
  | "done"
  | "failed";

/** Finished attempts kept for the usage panel. */
const MAX_ACTIVITY = 300;

export const EMPTY_BOARD: StagerowBoard = {
  version: 1,
  orchestrator: null,
  plan: null,
  assignments: {},
  gates: {},
  runtimeMode: DEFAULT_RUNTIME_MODE,
  run: null,
  activity: [],
  versions: [STAGEROW_FIRST_VERSION],
};

/** The version being worked on. The ones before it are finished and never change. */
export const currentVersion = (board: StagerowBoard): StagerowVersion =>
  board.versions.at(-1) ?? STAGEROW_FIRST_VERSION;

const withCurrentVersion = (
  board: StagerowBoard,
  change: Partial<StagerowVersion>,
): ReadonlyArray<StagerowVersion> => [
  ...board.versions.slice(0, -1),
  { ...currentVersion(board), ...change },
];

/** Task ids come from a model, so one can name something on `Object.prototype`. */
const own = <A>(record: Readonly<Record<string, A>>, key: string): A | null =>
  Object.hasOwn(record, key) ? (record[key] as A) : null;

export const taskRunOf = (board: StagerowBoard, taskId: string): StagerowTaskRun | null =>
  board.run === null ? null : own(board.run.tasks, taskId);

export const assignmentOf = (board: StagerowBoard, taskId: string): ModelSelection | null =>
  own(board.assignments, taskId);

export const isGated = (board: StagerowBoard, task: StagerowTask): boolean =>
  own(board.gates, task.id) ?? task.approvalGate;

/** A run that can still start or finish work. */
export const isRunOpen = (board: StagerowBoard): boolean =>
  board.run !== null && board.run.status !== "completed";

export const isTaskActive = (run: StagerowTaskRun | null): boolean =>
  run?.state === "launching" || run?.state === "running";

const dependenciesDone = (board: StagerowBoard, task: StagerowTask): boolean =>
  task.dependsOn.every((id) => taskRunOf(board, id)?.state === "done");

export function taskStatus(board: StagerowBoard, task: StagerowTask): StagerowTaskStatus {
  const run = taskRunOf(board, task.id);
  if (run === null) return dependenciesDone(board, task) ? "queued" : "waiting";
  return run.state === "launching" ? "running" : run.state;
}

export const unassignedTasks = (board: StagerowBoard): ReadonlyArray<StagerowTask> =>
  board.plan?.tasks.filter((task) => assignmentOf(board, task.id) === null) ?? [];

/** Tasks to start now, in plan order. */
export function readyTasks(board: StagerowBoard): ReadonlyArray<StagerowTask> {
  if (board.plan === null || board.run?.status !== "running") return [];
  return board.plan.tasks.filter(
    (task) =>
      taskRunOf(board, task.id) === null &&
      assignmentOf(board, task.id) !== null &&
      dependenciesDone(board, task),
  );
}

/** Each task's column: one past the deepest thing it depends on. */
export function planStages(plan: StagerowPlan): ReadonlyArray<ReadonlyArray<StagerowTask>> {
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  const depths = new Map<StagerowTaskId, number>();
  const depthOf = (task: StagerowTask): number => {
    const known = depths.get(task.id);
    if (known !== undefined) return known;
    // Plans are checked for loops on the way in; this keeps a hand-edited file from recursing.
    depths.set(task.id, 0);
    let depth = 0;
    for (const id of task.dependsOn) {
      const dependency = byId.get(id);
      if (dependency !== undefined) depth = Math.max(depth, depthOf(dependency) + 1);
    }
    depths.set(task.id, depth);
    return depth;
  };
  const stages: StagerowTask[][] = [];
  for (const task of plan.tasks) (stages[depthOf(task)] ??= []).push(task);
  // Order each stage by where its dependencies sit, so fewer lines cross.
  const row = new Map<StagerowTaskId, number>();
  return stages.map((stage) => {
    const weight = (task: StagerowTask) =>
      task.dependsOn.length === 0
        ? 0
        : task.dependsOn.reduce((sum, id) => sum + (row.get(id) ?? 0), 0) / task.dependsOn.length;
    const ordered = [...stage].sort((a, b) => weight(a) - weight(b));
    ordered.forEach((task, index) => row.set(task.id, index));
    return ordered;
  });
}

const withRun = (board: StagerowBoard, change: (run: StagerowRun) => StagerowRun) =>
  board.run === null ? board : { ...board, run: change(board.run) };

const withTaskRun = (
  board: StagerowBoard,
  taskId: string,
  change: (run: StagerowTaskRun) => StagerowTaskRun,
): StagerowBoard => {
  const current = taskRunOf(board, taskId);
  if (current === null) return board;
  return withRun(board, (run) => ({
    ...run,
    tasks: { ...run.tasks, [taskId]: change(current) },
  }));
};

export const setOrchestrator =
  (threadId: ThreadId, modelSelection: ModelSelection, request: string): BoardChange =>
  (board) => ({
    ...board,
    orchestrator: { threadId, modelSelection, appliedMessageId: null },
    versions: withCurrentVersion(board, { request: storedRequest(request) }),
  });

/** The rest is in the orchestrator's own chat. */
const MAX_REQUEST = 4_000;
const storedRequest = (request: string) => request.trim().slice(0, MAX_REQUEST);

/** What this version's own agents finished, without the work of the versions before it. */
export const versionActivity = (board: StagerowBoard): ReadonlyArray<StagerowActivity> => {
  const { startedAt } = currentVersion(board);
  return startedAt === null
    ? board.activity
    : board.activity.filter((entry) => entry.endedAt > startedAt);
};

/** A version can be left once some of it has run and no agent is still at work. */
export const canStartVersion = (board: StagerowBoard): boolean =>
  board.plan !== null &&
  !Object.values(board.run?.tasks ?? {}).some(isTaskActive) &&
  (board.run !== null || versionActivity(board).length > 0);

/** Leaves version `from` as it is and clears the board for the next one's plan. */
export const startVersion =
  (input: {
    readonly from: number;
    readonly request: string;
    readonly threadId: ThreadId;
    readonly modelSelection: ModelSelection;
    readonly snapshot: StagerowVersion["snapshot"];
    readonly now: string;
  }): BoardChange =>
  (board) =>
    currentVersion(board).number !== input.from || !canStartVersion(board)
      ? board
      : {
          ...board,
          orchestrator: {
            threadId: input.threadId,
            modelSelection: input.modelSelection,
            appliedMessageId: null,
          },
          plan: null,
          assignments: {},
          gates: {},
          run: null,
          versions: [
            ...withCurrentVersion(board, {
              finishedAt: board.run?.endedAt ?? input.now,
              snapshot: input.snapshot,
            }),
            {
              ...STAGEROW_FIRST_VERSION,
              number: input.from + 1,
              request: storedRequest(input.request),
              startedAt: input.now,
            },
          ],
        };

/** An empty name goes back to the number. */
export const renameVersion =
  (number: number, name: string): BoardChange =>
  (board) => ({
    ...board,
    versions: board.versions.map((version) =>
      version.number === number ? { ...version, name: name.trim() || null } : version,
    ),
  });

/**
 * Puts a plan on the board. Models and gates stay with the tasks whose ids stay. Refused once there
 * is a run: while it is open its agents would be lost, and when it is done the version is finished.
 */
export const applyPlan =
  (plan: StagerowPlan, source: { threadId: ThreadId; messageId: MessageId }): BoardChange =>
  (board) => {
    if (
      board.run !== null ||
      board.orchestrator?.threadId !== source.threadId ||
      board.orchestrator.appliedMessageId === source.messageId
    )
      return board;
    const keep = <A>(record: Readonly<Record<string, A>>) =>
      Object.fromEntries(
        Object.entries(record).filter(([id]) => plan.tasks.some((task) => task.id === id)),
      );
    return {
      ...board,
      orchestrator: { ...board.orchestrator, appliedMessageId: source.messageId },
      plan,
      assignments: keep(board.assignments),
      gates: keep(board.gates),
    };
  };

/** Models can change until a task starts, and again once it has failed. */
export const canAssign = (board: StagerowBoard, taskId: string): boolean => {
  const run = taskRunOf(board, taskId);
  return run === null || run.state === "failed" || !isRunOpen(board);
};

export const assignModel =
  (taskIds: ReadonlyArray<string>, selection: ModelSelection | null): BoardChange =>
  (board) => {
    const allowed = taskIds.filter(
      (id) => canAssign(board, id) && board.plan?.tasks.some((task) => task.id === id),
    );
    if (allowed.length === 0) return board;
    const assignments = Object.fromEntries(
      Object.entries(board.assignments).filter(([id]) => !allowed.includes(id)),
    );
    if (selection !== null) for (const id of allowed) assignments[id] = selection;
    return { ...board, assignments };
  };

/** A gate is read when the work finishes; after that only an approval lets it through. */
export const canSetGate = (board: StagerowBoard, taskId: string): boolean => {
  const state = taskRunOf(board, taskId)?.state;
  return !isRunOpen(board) || (state !== "awaiting_approval" && state !== "done");
};

export const setGate =
  (taskId: string, gated: boolean): BoardChange =>
  (board) =>
    canSetGate(board, taskId) ? { ...board, gates: { ...board.gates, [taskId]: gated } } : board;

export const setRuntimeMode =
  (runtimeMode: StagerowBoard["runtimeMode"]): BoardChange =>
  (board) => ({ ...board, runtimeMode });

export const startRun =
  (input: { readonly runId: string; readonly now: string }): BoardChange =>
  (board) =>
    board.plan === null || isRunOpen(board) || unassignedTasks(board).length > 0
      ? board
      : {
          ...board,
          run: {
            id: input.runId,
            status: "running",
            startedAt: input.now,
            endedAt: null,
            tasks: {},
          },
        };

/** Paused runs start nothing new. Agents already at work finish. */
export const setPaused =
  (paused: boolean): BoardChange =>
  (board) =>
    isRunOpen(board)
      ? withRun(board, (run) => ({ ...run, status: paused ? "paused" : "running" }))
      : board;

/** Ends an open run so the plan can change. Refused while an agent is at work. */
export const closeRun: BoardChange = (board) =>
  board.run === null || Object.values(board.run.tasks).some(isTaskActive)
    ? board
    : { ...board, run: null };

export const beginLaunch =
  (
    taskId: StagerowTaskId,
    input: Pick<StagerowTaskRun, "threadId" | "commandId" | "messageId" | "prompt"> & {
      readonly runId: string;
      readonly now: string;
    },
  ): BoardChange =>
  (board) => {
    if (board.run?.id !== input.runId) return board;
    if (!readyTasks(board).some((task) => task.id === taskId)) return board;
    const modelSelection = assignmentOf(board, taskId);
    if (modelSelection === null) return board;
    return withRun(board, (run) => ({
      ...run,
      tasks: {
        ...run.tasks,
        [taskId]: {
          state: "launching",
          attempt: 1,
          threadId: input.threadId,
          commandId: input.commandId,
          messageId: input.messageId,
          followUp: false,
          prompt: input.prompt,
          modelSelection,
          startedAt: input.now,
          endedAt: null,
          error: null,
          files: [],
          usage: null,
        },
      },
    }));
  };

/** Changes one attempt, and only while it is still the one the caller saw. */
const forAttempt =
  (
    taskId: string,
    messageId: MessageId,
    change: (board: StagerowBoard, run: StagerowTaskRun) => StagerowBoard,
  ): BoardChange =>
  (board) => {
    const run = taskRunOf(board, taskId);
    return run === null || run.messageId !== messageId ? board : change(board, run);
  };

export const markLaunched = (taskId: string, messageId: MessageId): BoardChange =>
  forAttempt(taskId, messageId, (board, current) =>
    current.state !== "launching"
      ? board
      : withTaskRun(board, taskId, (run) => ({ ...run, state: "running", prompt: "" })),
  );

export interface TaskOutcome {
  readonly error: string | null;
  readonly files: ReadonlyArray<string>;
  readonly usage: StagerowTokenUsage | null;
}

const completeIfDone = (board: StagerowBoard, now: string): StagerowBoard =>
  board.plan !== null &&
  isRunOpen(board) &&
  board.plan.tasks.every((task) => taskRunOf(board, task.id)?.state === "done")
    ? withRun(board, (run) => ({ ...run, status: "completed", endedAt: now }))
    : board;

export const settleTask = (
  taskId: StagerowTaskId,
  messageId: MessageId,
  outcome: TaskOutcome,
  now: string,
): BoardChange =>
  forAttempt(taskId, messageId, (board, current) => {
    const task = board.plan?.tasks.find((candidate) => candidate.id === taskId);
    if (task === undefined || board.run === null || !isTaskActive(current)) return board;
    const state =
      outcome.error !== null ? "failed" : isGated(board, task) ? "awaiting_approval" : "done";
    const activity: StagerowActivity = {
      runId: board.run.id,
      taskId,
      taskTitle: task.title,
      threadId: current.threadId,
      instanceId: current.modelSelection.instanceId,
      model: current.modelSelection.model,
      outcome: outcome.error === null ? "done" : "failed",
      durationMs: Math.max(0, Date.parse(now) - Date.parse(current.startedAt)) || 0,
      usage: outcome.usage,
      endedAt: now,
    };
    return completeIfDone(
      {
        ...withTaskRun(board, taskId, (run) => ({
          ...run,
          state,
          prompt: "",
          endedAt: now,
          error: outcome.error,
          files: outcome.files,
          usage: outcome.usage,
        })),
        activity: [...board.activity, activity].slice(-MAX_ACTIVITY),
      },
      now,
    );
  });

/** Lets dependent work start: signs off gated work, or takes a failed task's result as it is. */
export const approveTask = (taskId: string, messageId: MessageId, now: string): BoardChange =>
  forAttempt(taskId, messageId, (board, current) =>
    current.state !== "awaiting_approval" && current.state !== "failed"
      ? board
      : completeIfDone(
          withTaskRun(board, taskId, (run) => ({ ...run, state: "done", error: null })),
          now,
        ),
  );

/** Sends a message to the agent that did the work, and waits for it to finish again. */
export const followUpTask = (
  taskId: string,
  seen: MessageId,
  input: Pick<StagerowTaskRun, "commandId" | "messageId" | "prompt"> & { readonly now: string },
): BoardChange =>
  forAttempt(taskId, seen, (board, current) =>
    current.state !== "awaiting_approval" && current.state !== "failed"
      ? board
      : withTaskRun(board, taskId, (run) => ({
          ...run,
          state: "launching",
          followUp: true,
          commandId: input.commandId,
          messageId: input.messageId,
          prompt: input.prompt,
          startedAt: input.now,
          endedAt: null,
          error: null,
        })),
  );

/** Starts a failed task over in a new thread, with whatever model it has now. */
export const retryTask = (
  taskId: string,
  seen: MessageId,
  input: Pick<StagerowTaskRun, "threadId" | "commandId" | "messageId" | "prompt"> & {
    readonly now: string;
  },
): BoardChange =>
  forAttempt(taskId, seen, (board, current) =>
    current.state !== "failed"
      ? board
      : withTaskRun(board, taskId, (run) => ({
          ...run,
          state: "launching",
          attempt: run.attempt + 1,
          followUp: false,
          threadId: input.threadId,
          commandId: input.commandId,
          messageId: input.messageId,
          prompt: input.prompt,
          modelSelection: assignmentOf(board, taskId) ?? run.modelSelection,
          startedAt: input.now,
          endedAt: null,
          error: null,
          files: [],
          usage: null,
        })),
  );

export interface ProviderActivity {
  readonly tasks: number;
  readonly failed: number;
  readonly running: number;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Some finished work came from a provider that does not report tokens. */
  readonly tokensPartial: boolean;
}

const NO_ACTIVITY: ProviderActivity = {
  tasks: 0,
  failed: 0,
  running: 0,
  durationMs: 0,
  inputTokens: 0,
  outputTokens: 0,
  tokensPartial: false,
};

/** Work per provider instance over every run on this board. */
export function activityByProvider(board: StagerowBoard): ReadonlyMap<string, ProviderActivity> {
  const byInstance = new Map<string, ProviderActivity>();
  const add = (instanceId: string, change: (current: ProviderActivity) => ProviderActivity) =>
    byInstance.set(instanceId, change(byInstance.get(instanceId) ?? NO_ACTIVITY));
  for (const entry of board.activity) {
    add(entry.instanceId, (current) => ({
      ...current,
      tasks: current.tasks + 1,
      failed: current.failed + (entry.outcome === "failed" ? 1 : 0),
      durationMs: current.durationMs + entry.durationMs,
      inputTokens: current.inputTokens + (entry.usage?.inputTokens ?? 0),
      outputTokens: current.outputTokens + (entry.usage?.outputTokens ?? 0),
      tokensPartial: current.tokensPartial || entry.usage === null,
    }));
  }
  for (const run of Object.values(board.run?.tasks ?? {})) {
    if (isTaskActive(run))
      add(run.modelSelection.instanceId, (current) => ({
        ...current,
        running: current.running + 1,
      }));
  }
  return byInstance;
}
