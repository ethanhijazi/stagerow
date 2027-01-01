import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  STAGEROW_BOARD_PATH,
  STAGEROW_MANIFEST_PATH,
  STAGEROW_SHARED_NOTES_PATH,
  StagerowBoard,
  StagerowManifest,
  type StagerowPlan,
  type StagerowSnapshot,
  type StagerowTask,
  type StagerowTaskRun,
  stagerowNotesPath,
  stagerowOrchestratorThreadId,
  stagerowTaskThreadId,
  StagerowVersionRecord,
  stagerowVersionPath,
} from "@t3tools/contracts/stagerow";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  type BoardChange,
  EMPTY_BOARD,
  applyPlan,
  approveTask,
  assignmentOf,
  beginLaunch,
  canStartVersion,
  currentVersion,
  followUpTask,
  isGated,
  isRunOpen,
  isTaskActive,
  markLaunched,
  readyTasks,
  retryTask,
  setOrchestrator,
  settleTask,
  startRun,
  startVersion,
  taskRunOf,
  versionActivity,
} from "./engine.ts";
import {
  approveManifestEntry,
  manifestEntry,
  manifestForRun,
  putManifestEntry,
} from "./manifest.ts";
import { createStagerowNotes, type NotesChange, parseNotes, sharedNotes } from "./notes.ts";
import { parsePlan } from "./plan.ts";
import {
  buildFixPrompt,
  changeRequestPrompt,
  nextVersionPrompt,
  openablePagePrompt,
  orchestratorPrompt,
  sharedNotesFile,
  taskPrompt,
} from "./prompts.ts";
import { type ThreadResult, type ThreadResultSource, readThreadResult } from "./threadResult.ts";
import { type PastVersion, parseVersionRecord, projectHistory } from "./versions.ts";

export interface StagerowMessage {
  readonly threadId: ThreadId;
  readonly commandId: CommandId;
  readonly messageId: MessageId;
  readonly text: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: StagerowBoard["runtimeMode"];
}

export type SendResult =
  | { readonly ok: true }
  /** `retry` when nobody knows whether it arrived; the same ids make sending again safe. */
  | { readonly ok: false; readonly retry: boolean; readonly error: string };

/** What the controller needs from an app. Reads and writes reject when the server is away. */
export interface StagerowPorts {
  readonly workspaceRoot: string;
  /** Null when the file does not exist. */
  readonly readFile: (path: string) => Promise<string | null>;
  /** Replaces the file only while it still holds `expected`; null means it was not there. */
  readonly writeFile: (
    path: string,
    contents: string,
    expected: string | null,
  ) => Promise<"written" | "changed">;
  readonly launch: (message: StagerowMessage & { readonly title: string }) => Promise<SendResult>;
  readonly send: (message: StagerowMessage) => Promise<SendResult>;
  /** What the live thread list says. `unavailable` while the server is away. */
  readonly threadPhase: (threadId: ThreadId) => "active" | "settled" | "missing" | "unavailable";
  /** Changes when the thread starts or ends a turn, not while one streams. */
  readonly threadTurn: (threadId: ThreadId) => string;
  readonly threadError: (threadId: ThreadId) => string | null;
  /** Null when the thread no longer exists. */
  readonly readThread: (threadId: ThreadId) => Promise<ThreadResultSource | null>;
  /** Calls back when a thread's phase or turn changes. */
  readonly watchThreads: (threadIds: ReadonlyArray<ThreadId>, onChange: () => void) => () => void;
  /** Keeps the project's files for this version. Says why when they could not be kept. */
  readonly saveSnapshot: (version: number) => Promise<StagerowSnapshot>;
  readonly newId: () => string;
  readonly now: () => string;
}

export interface StagerowState {
  readonly phase: "loading" | "ready" | "unreadable";
  readonly board: StagerowBoard;
  readonly manifest: StagerowManifest | null;
  /** The orchestrator's newest plan that could not be used. */
  readonly planIssues: ReadonlyArray<string>;
  /** A newer plan can't go on the board while this one has a run, open or finished. */
  readonly planHeld: boolean;
  readonly error: string | null;
}

const RETRY_MS = 4_000;
const MAX_CONFLICTS = 8;

const decodeBoard = Schema.decodeUnknownOption(Schema.fromJsonString(StagerowBoard));
const encodeBoard = Schema.encodeSync(StagerowBoard);
const encodeVersionRecord = Schema.encodeSync(StagerowVersionRecord);
const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(StagerowManifest));
const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const errorText = (error: unknown): string =>
  error instanceof Error && error.message !== "" ? error.message : String(error);

/** Whether another task's agent was writing in the workspace during this attempt. */
function ranAlone(board: StagerowBoard, taskId: string, run: StagerowTaskRun): boolean {
  return Object.entries(board.run?.tasks ?? {}).every(
    ([id, other]) => id === taskId || (other.endedAt !== null && other.endedAt <= run.startedAt),
  );
}

/**
 * Runs one project's board. All state is in the workspace files, so any window can take over: a
 * launch is saved with its ids before it is sent, and the server drops a repeated id.
 */
export function createStagerowController(ports: StagerowPorts) {
  let phase: StagerowState["phase"] = "loading";
  let confirmed: { readonly board: StagerowBoard; readonly contents: string | null } = {
    board: EMPTY_BOARD,
    contents: null,
  };
  let pending: ReadonlyArray<BoardChange> = [];
  let manifest: StagerowManifest | null = null;
  let planIssues: ReadonlyArray<string> = [];
  let planHeld = false;
  let error: string | null = null;
  let state: StagerowState = {
    phase,
    board: EMPTY_BOARD,
    manifest,
    planIssues,
    planHeld,
    error,
  };
  const listeners = new Set<() => void>();
  const inFlight = new Set<string>();
  let writes: Promise<unknown> = Promise.resolve();
  let manifestWrites: Promise<unknown> = Promise.resolve();
  let pumping = false;
  let pumpAgain = false;
  let disposed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let watched = "";
  let unwatch = () => {};
  let planReadAt = "";
  const notesListeners = new Set<() => void>();
  let sharedWrites: Promise<unknown> = Promise.resolve();

  /** What the user shared in every version up to the one on the board, oldest first. */
  const readSharedNotes = async () =>
    sharedNotes(
      await Promise.all(
        confirmed.board.versions.map(async ({ number }) => {
          const contents = await ports.readFile(stagerowNotesPath(number));
          return { version: number, notes: (contents && parseNotes(contents)) || [] };
        }),
      ),
    );

  /** Brings the orchestrator's copy up to date and returns what is in it. */
  const writeSharedNotes = (): Promise<ReadonlyArray<string>> => {
    const written = sharedWrites.then(async () => {
      const shared = await readSharedNotes();
      const current = await ports.readFile(STAGEROW_SHARED_NOTES_PATH);
      const contents = sharedNotesFile(shared);
      if (contents !== current && (current !== null || shared.length > 0))
        await ports.writeFile(STAGEROW_SHARED_NOTES_PATH, contents, null);
      return shared;
    });
    sharedWrites = written.catch(() => undefined);
    return written;
  };

  const openNotes = (version: number) => ({
    version,
    file: createStagerowNotes(ports, stagerowNotesPath(version), {
      onChange: () => {
        for (const listener of notesListeners) listener();
      },
      onShared: writeSharedNotes,
    }),
  });
  let notes = openNotes(1);

  /** Each version has its own notes. What is still unsaved in the last one's saves itself. */
  const showNotes = async () => {
    const { number } = currentVersion(confirmed.board);
    if (notes.version !== number) notes = openNotes(number);
    await notes.file.refresh();
  };

  const publish = () => {
    if (disposed) return;
    const board = pending.reduce((current, change) => change(current), confirmed.board);
    state = { phase, board, manifest, planIssues, planHeld, error };
    watchThreads(board);
    for (const listener of listeners) listener();
  };

  const watchThreads = (board: StagerowBoard) => {
    const ids = [
      ...(board.orchestrator === null ? [] : [board.orchestrator.threadId]),
      ...Object.values(board.run?.tasks ?? {})
        .filter(isTaskActive)
        .map((run) => run.threadId),
    ];
    const key = ids.join("\n");
    if (key === watched) return;
    watched = key;
    unwatch();
    unwatch = ids.length === 0 ? () => {} : ports.watchThreads(ids, pump);
  };

  const retryLater = () => {
    if (disposed || retryTimer !== null) return;
    // oxlint-disable-next-line effecttsgo/global-timers -- plain promises at the app edge, cleared on dispose
    retryTimer = setTimeout(() => {
      retryTimer = null;
      pump();
    }, RETRY_MS);
  };

  const readBoard = async () => {
    const contents = await ports.readFile(STAGEROW_BOARD_PATH);
    if (contents === null) {
      confirmed = { board: EMPTY_BOARD, contents };
      phase = "ready";
      return;
    }
    const board = Option.getOrNull(decodeBoard(contents));
    // Never overwrite a board this version cannot read.
    phase = board === null ? "unreadable" : "ready";
    confirmed = { board: board ?? EMPTY_BOARD, contents };
  };

  const commit = async (change: BoardChange): Promise<boolean> => {
    try {
      for (let conflicts = 0; conflicts < MAX_CONFLICTS; conflicts += 1) {
        if (phase !== "ready") return false;
        const board = change(confirmed.board);
        if (board === confirmed.board) return false;
        const contents = toJson(encodeBoard(board));
        const result = await ports.writeFile(STAGEROW_BOARD_PATH, contents, confirmed.contents);
        if (result === "written") {
          confirmed = { board, contents };
          error = null;
          return true;
        }
        await readBoard();
      }
      throw new Error("The board kept changing while it was being saved. Try again.");
    } catch (cause) {
      error = errorText(cause);
      throw cause;
    } finally {
      pending = pending.filter((other) => other !== change);
      publish();
    }
  };

  /** Shows the change at once and saves it. Resolves to whether it still applied. */
  const change = (next: BoardChange): Promise<boolean> => {
    // Its own function, so the same change queued twice is dropped from the queue once.
    const queued: BoardChange = (board) => next(board);
    pending = [...pending, queued];
    publish();
    const saved = writes.then(() => commit(queued));
    writes = saved.catch(() => undefined);
    void saved.then(pump, retryLater);
    return saved;
  };

  const readManifest = async () => {
    const contents = await ports.readFile(STAGEROW_MANIFEST_PATH);
    const parsed = contents === null ? null : Option.getOrNull(decodeManifest(contents));
    return { contents, parsed };
  };

  const updateManifest = (
    next: (current: StagerowManifest | null) => StagerowManifest,
  ): Promise<StagerowManifest> => {
    const saved = manifestWrites.then(async () => {
      for (let conflicts = 0; conflicts < MAX_CONFLICTS; conflicts += 1) {
        const { contents, parsed } = await readManifest();
        // An agent broke the file. Keep its copy and go on with a new one.
        if (contents !== null && parsed === null)
          await ports.writeFile(
            STAGEROW_MANIFEST_PATH.replace(/\.json$/, `.broken-${Date.parse(ports.now())}.json`),
            contents,
            null,
          );
        const updated = next(parsed);
        if (updated !== parsed) {
          const written = await ports.writeFile(STAGEROW_MANIFEST_PATH, toJson(updated), contents);
          if (written === "changed") continue;
        }
        manifest = updated;
        publish();
        return updated;
      }
      throw new Error("The manifest kept changing while it was being saved. Try again.");
    });
    manifestWrites = saved.catch(() => undefined);
    return saved;
  };

  const currentManifest = (plan: StagerowPlan) =>
    updateManifest((current) => current ?? manifestForRun(null, plan, ports.now()));

  const recordResult = async (
    board: StagerowBoard,
    plan: StagerowPlan,
    task: StagerowTask,
    run: StagerowTaskRun,
    result: ThreadResult,
    gated: boolean,
  ): Promise<ReadonlyArray<string>> => {
    const now = ports.now();
    const files = [
      ...new Set([
        // A change request adds to what the first attempt made.
        ...(run.followUp ? run.files : []),
        ...result.files,
        ...(ranAlone(board, task.id, run) ? result.checkpointFiles : []),
      ]),
    ];
    const entry = manifestEntry({
      task,
      report: result.report,
      lastMessage: result.lastMessage,
      files,
      gated,
      now,
    });
    await updateManifest((current) =>
      putManifestEntry(entry)(current ?? manifestForRun(null, plan, now)),
    );
    return files;
  };

  const settle = async (task: StagerowTask, run: StagerowTaskRun): Promise<boolean> => {
    const source = await ports.readThread(run.threadId);
    const finish = (
      failure: string | null,
      files: ReadonlyArray<string>,
      usage: ThreadResult["usage"],
    ) => change(settleTask(task.id, run.messageId, { error: failure, files, usage }, ports.now()));
    if (source === null) return finish("Its thread was deleted.", run.files, null);
    const result = readThreadResult(source, run.messageId, ports.workspaceRoot);
    if (result === null) return false;
    const blocked = result.report?.status === "blocked";
    if (result.status !== "completed" || blocked) {
      const failure = blocked
        ? result.report?.summary || "The agent reported that it could not finish."
        : result.status === "interrupted"
          ? "The agent was stopped."
          : (ports.threadError(run.threadId) ?? "The agent's turn failed.");
      return finish(failure, result.files, result.usage);
    }
    const { board } = confirmed;
    if (board.plan === null) return false;
    const files = await recordResult(board, board.plan, task, run, result, isGated(board, task));
    return finish(null, files, result.usage);
  };

  const deliver = async (task: StagerowTask, run: StagerowTaskRun): Promise<boolean> => {
    const message: StagerowMessage = {
      threadId: run.threadId,
      commandId: run.commandId,
      messageId: run.messageId,
      text: run.prompt,
      modelSelection: run.modelSelection,
      runtimeMode: confirmed.board.runtimeMode,
    };
    const sent = run.followUp
      ? await ports.send(message)
      : await ports.launch({ ...message, title: task.title });
    if (sent.ok) return change(markLaunched(task.id, run.messageId));
    if (sent.retry) {
      retryLater();
      return false;
    }
    return change(
      settleTask(
        task.id,
        run.messageId,
        { error: sent.error, files: run.files, usage: null },
        ports.now(),
      ),
    );
  };

  /** Moves one task on in the background, once at a time. */
  const advance = (task: StagerowTask, run: StagerowTaskRun) => {
    if (inFlight.has(task.id)) return;
    let work: () => Promise<boolean>;
    if (run.state === "launching") work = () => deliver(task, run);
    else {
      const threadPhase = ports.threadPhase(run.threadId);
      if (threadPhase === "active" || threadPhase === "unavailable") return;
      work = () => settle(task, run);
    }
    inFlight.add(task.id);
    void work()
      .catch((cause: unknown) => {
        error = errorText(cause);
        publish();
        return false;
      })
      .then((moved) => {
        inFlight.delete(task.id);
        if (moved) pump();
        // The thread list can run ahead of the thread itself.
        else retryLater();
      });
  };

  /** Takes a finished orchestrator reply onto the board. */
  const readPlan = async () => {
    const { orchestrator } = confirmed.board;
    if (orchestrator === null || ports.threadPhase(orchestrator.threadId) !== "settled") return;
    const readAt = JSON.stringify([
      orchestrator.threadId,
      ports.threadTurn(orchestrator.threadId),
      confirmed.board.run === null,
    ]);
    if (readAt === planReadAt) return;
    const source = await ports.readThread(orchestrator.threadId);
    if (source === null) return;
    planReadAt = readAt;
    let issues: ReadonlyArray<string> = [];
    let held = false;
    for (const message of [...source.messages].reverse()) {
      if (message.role !== "assistant" || message.streaming) continue;
      const parsed = parsePlan(message.text);
      if (parsed.kind === "none") continue;
      if (parsed.kind === "invalid") issues = parsed.issues;
      else if (orchestrator.appliedMessageId !== message.id) {
        held = confirmed.board.run !== null;
        if (!held)
          await change(
            applyPlan(parsed.plan, { threadId: orchestrator.threadId, messageId: message.id }),
          );
      }
      break;
    }
    if (issues.join() !== planIssues.join() || held !== planHeld) {
      planIssues = issues;
      planHeld = held;
      publish();
    }
  };

  const step = async () => {
    await writes;
    if (phase !== "ready") return;
    await readPlan();
    const { board } = confirmed;
    if (board.plan === null || board.run === null) return;
    for (const task of board.plan.tasks) {
      const run = taskRunOf(board, task.id);
      if (run !== null && isTaskActive(run)) advance(task, run);
    }
    const ready = readyTasks(board);
    if (ready.length === 0) return;
    const context = await currentManifest(board.plan);
    for (const task of ready) {
      await change(
        beginLaunch(task.id, {
          runId: board.run.id,
          now: ports.now(),
          threadId: stagerowTaskThreadId(ports.newId()),
          commandId: CommandId.make(ports.newId()),
          messageId: MessageId.make(ports.newId()),
          prompt: taskPrompt(board.plan, task, context),
        }),
      );
    }
  };

  function pump(): void {
    if (disposed) return;
    if (pumping) {
      pumpAgain = true;
      return;
    }
    pumping = true;
    void (async () => {
      do {
        pumpAgain = false;
        try {
          await step();
        } catch (cause) {
          error = errorText(cause);
          publish();
          retryLater();
        }
      } while (pumpAgain && !disposed);
      pumping = false;
    })();
  }

  const load = async () => {
    try {
      await readBoard();
      await showNotes();
      manifest = (await readManifest()).parsed;
      error = null;
      publish();
      pump();
    } catch (cause) {
      error = errorText(cause);
      publish();
      if (phase === "loading" && !disposed) {
        // oxlint-disable-next-line effecttsgo/global-timers -- as above
        setTimeout(() => void refresh(), RETRY_MS);
      }
    }
  };

  /** Rereads the files, which another window or device may have changed. */
  const refresh = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    const done = writes.then(load);
    writes = done;
    return done;
  };

  /** The finished versions of `board`, oldest first, as their files have them. */
  const readPastVersions = (board: StagerowBoard): Promise<ReadonlyArray<PastVersion>> =>
    Promise.all(
      board.versions
        .filter((version) => version.finishedAt !== null)
        .map(async (version) => {
          const contents = await ports.readFile(stagerowVersionPath(version.number));
          return { version, record: contents === null ? null : parseVersionRecord(contents) };
        }),
    );

  /** A fresh orchestrator on the user's words and, after the first version, all that came before. */
  const launchOrchestrator = async (
    request: string,
    modelSelection: ModelSelection,
    version: number,
    past: ReadonlyArray<PastVersion>,
  ) => {
    await notes.file.save();
    const shared = await writeSharedNotes();
    const threadId = stagerowOrchestratorThreadId(ports.newId());
    const sent = await ports.launch({
      threadId,
      commandId: CommandId.make(ports.newId()),
      messageId: MessageId.make(ports.newId()),
      text:
        past.length === 0
          ? orchestratorPrompt(request, shared)
          : nextVersionPrompt({ request, version, history: projectHistory(past), notes: shared }),
      modelSelection,
      runtimeMode: confirmed.board.runtimeMode,
      // oxlint-disable-next-line t3code/no-untranslated-copy -- a thread title, stored on the server
      title: "Orchestrator",
    });
    return { threadId, sent };
  };

  const planAndTask = (taskId: string) => {
    const { board } = confirmed;
    const task = board.plan?.tasks.find((candidate) => candidate.id === taskId);
    const run = taskRunOf(board, taskId);
    return board.plan === null || task === undefined || run === null
      ? null
      : { board, plan: board.plan, task, run };
  };

  /** An agent outside the plan, on the model that had the plan's last task. */
  const launchHelper = async (title: string, text: string): Promise<ThreadId> => {
    const { board } = confirmed;
    const last = board.plan?.tasks.at(-1);
    const modelSelection =
      (last && assignmentOf(board, last.id)) ?? board.orchestrator?.modelSelection;
    if (!modelSelection) throw new Error("Give a task a model first.");
    const threadId = stagerowTaskThreadId(ports.newId());
    const sent = await ports.launch({
      threadId,
      commandId: CommandId.make(ports.newId()),
      messageId: MessageId.make(ports.newId()),
      text,
      modelSelection,
      runtimeMode: board.runtimeMode,
      title,
    });
    if (!sent.ok) throw new Error(sent.error);
    return threadId;
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh,
    change,
    /** The sticky notes of the version on the board. Apart from the state, for typing changes them. */
    notes: {
      getState: () => notes.file.getState(),
      subscribe: (listener: () => void) => {
        notesListeners.add(listener);
        return () => void notesListeners.delete(listener);
      },
      /** Shows at once and is saved shortly after. */
      change: (next: NotesChange) => notes.file.change(next),
    },
    /** Opens a planning thread on the brief. */
    startPlanning: async (brief: string, modelSelection: ModelSelection): Promise<SendResult> => {
      const { board } = confirmed;
      const { threadId, sent } = await launchOrchestrator(
        brief,
        modelSelection,
        currentVersion(board).number,
        await readPastVersions(board),
      );
      if (sent.ok) await change(setOrchestrator(threadId, modelSelection, brief));
      return sent;
    },
    /**
     * Saves the version on the board as it is and opens a planning thread for the next one. Until
     * that thread exists the board stays as it was, so a failure costs nothing.
     */
    startNextVersion: async (
      request: string,
      modelSelection: ModelSelection,
    ): Promise<SendResult> => {
      // Another window may have gone on with this version, or already left it.
      await refresh();
      const { board } = confirmed;
      if (phase !== "ready" || !canStartVersion(board))
        throw new Error("This version can't be finished yet. Look at the board and try again.");
      const { number } = currentVersion(board);
      const past = await readPastVersions(board);
      const snapshot = await ports.saveSnapshot(number);
      const record: StagerowVersionRecord = {
        version: 1,
        number,
        board: { ...board, activity: versionActivity(board) },
        manifest: (await readManifest()).parsed,
      };
      const path = stagerowVersionPath(number);
      const contents = toJson(encodeVersionRecord(record));
      // What an attempt that got no further left there.
      const written = await ports.writeFile(path, contents, await ports.readFile(path));
      if (written === "changed") throw new Error("Another window is saving this version.");
      const { threadId, sent } = await launchOrchestrator(request, modelSelection, number + 1, [
        ...past,
        { version: currentVersion(board), record },
      ]);
      if (!sent.ok) return sent;
      const started = await change(
        startVersion({
          from: number,
          request,
          threadId,
          modelSelection,
          snapshot,
          now: ports.now(),
        }),
      );
      if (!started) throw new Error("This version changed meanwhile. Look at the board first.");
      await showNotes();
      return sent;
    },
    messageOrchestrator: async (text: string): Promise<SendResult | null> => {
      const { orchestrator, runtimeMode } = confirmed.board;
      if (orchestrator === null) return null;
      return ports.send({
        threadId: orchestrator.threadId,
        commandId: CommandId.make(ports.newId()),
        messageId: MessageId.make(ports.newId()),
        text,
        modelSelection: orchestrator.modelSelection,
        runtimeMode,
      });
    },
    /** Gives a failed build to a new agent. */
    fixBuild: (output: string) => launchHelper("Fix the build", buildFixPrompt(output)),
    /** Has a new agent make a page that opens without a build step or a server. */
    makeOpenable: () => launchHelper("Make a page that opens", openablePagePrompt),
    start: async () => {
      const { plan } = confirmed.board;
      if (plan === null || isRunOpen(confirmed.board)) return;
      await updateManifest((current) => manifestForRun(current, plan, ports.now()));
      await change(startRun({ runId: ports.newId(), now: ports.now() }));
    },
    /** Signs off gated work. For a failed task, takes what its thread holds now as the result. */
    approve: async (taskId: string) => {
      const found = planAndTask(taskId);
      if (found === null) return;
      const { board, plan, task, run } = found;
      if (run.state === "failed") {
        const source = await ports.readThread(run.threadId);
        const result = source && readThreadResult(source, run.messageId, ports.workspaceRoot);
        if (result === null) throw new Error("The agent is still working in this thread.");
        await recordResult(board, plan, task, run, result, false);
      } else {
        await updateManifest((current) =>
          approveManifestEntry(
            taskId,
            ports.now(),
          )(current ?? manifestForRun(null, plan, ports.now())),
        );
      }
      await change(approveTask(taskId, run.messageId, ports.now()));
    },
    requestChanges: async (taskId: string, feedback: string) => {
      const found = planAndTask(taskId);
      if (found === null) return;
      await change(
        followUpTask(taskId, found.run.messageId, {
          commandId: CommandId.make(ports.newId()),
          messageId: MessageId.make(ports.newId()),
          prompt: changeRequestPrompt(feedback),
          now: ports.now(),
        }),
      );
    },
    retry: async (taskId: string) => {
      const found = planAndTask(taskId);
      if (found === null) return;
      const context = await currentManifest(found.plan);
      await change(
        retryTask(taskId, found.run.messageId, {
          threadId: stagerowTaskThreadId(ports.newId()),
          commandId: CommandId.make(ports.newId()),
          messageId: MessageId.make(ports.newId()),
          prompt: taskPrompt(found.plan, found.task, context),
          now: ports.now(),
        }),
      );
    },
    dispose: () => {
      disposed = true;
      notes.file.dispose();
      notesListeners.clear();
      if (retryTimer !== null) clearTimeout(retryTimer);
      unwatch();
      listeners.clear();
    },
  };
}

export type StagerowController = ReturnType<typeof createStagerowController>;
