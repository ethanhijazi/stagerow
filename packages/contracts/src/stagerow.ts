import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  CommandId,
  IsoDateTime,
  MessageId,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import { RuntimeMode } from "./providerPolicy.ts";

/** Files Stagerow keeps in the target workspace. */
export const STAGEROW_DIRECTORY = ".stagerow";
export const STAGEROW_MANIFEST_PATH = ".stagerow/manifest.json";
export const STAGEROW_BOARD_PATH = ".stagerow/board.json";

/** One file per finished version, so the board stays small however long the project goes on. */
export const stagerowVersionPath = (version: number) =>
  `${STAGEROW_DIRECTORY}/versions/${version}.json`;

/**
 * The user's sticky notes, one file per version. Apart from the version records, which agents are
 * told to read in full, so that no agent is ever pointed at a private note.
 */
export const STAGEROW_NOTES_DIRECTORY = ".stagerow/notes";
export const stagerowNotesPath = (version: number) => `${STAGEROW_NOTES_DIRECTORY}/${version}.json`;
/** Only the notes the user shared, written out for the orchestrator to read while it plans. */
export const STAGEROW_SHARED_NOTES_PATH = ".stagerow/shared-notes.md";

export const STAGEROW_MAX_TASKS = 40;

/**
 * Marks the threads the studio starts, in their ids: set at creation, never changed, the same on
 * every device, and not passed on to a fork. Thread lists leave these out; the board opens them.
 */
export const STAGEROW_AGENT_THREAD_PREFIX = "stagerow-";
const ORCHESTRATOR_THREAD_PREFIX = `${STAGEROW_AGENT_THREAD_PREFIX}orchestrator-`;

export const stagerowTaskThreadId = (id: string) =>
  ThreadId.make(`${STAGEROW_AGENT_THREAD_PREFIX}${id}`);
export const stagerowOrchestratorThreadId = (id: string) =>
  ThreadId.make(`${ORCHESTRATOR_THREAD_PREFIX}${id}`);

export const isStagerowAgentThreadId = (id: string) => id.startsWith(STAGEROW_AGENT_THREAD_PREFIX);
export const isStagerowOrchestratorThreadId = (id: string) =>
  id.startsWith(ORCHESTRATOR_THREAD_PREFIX);

const Strings = Schema.Array(TrimmedNonEmptyString).pipe(
  Schema.withDecodingDefault(Effect.succeed([])),
);

export const StagerowTaskId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/),
).pipe(Schema.brand("StagerowTaskId"));
export type StagerowTaskId = typeof StagerowTaskId.Type;

export const StagerowTask = Schema.Struct({
  id: StagerowTaskId,
  title: TrimmedNonEmptyString,
  department: TrimmedNonEmptyString,
  description: TrimmedNonEmptyString,
  deliverables: Strings,
  /** Tasks whose work must be done, and approved when gated, before this one starts. */
  dependsOn: Schema.Array(StagerowTaskId).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  /** Finished work waits for the user before anything that depends on it starts. */
  approvalGate: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  /** Tool or MCP server hints for the agent. */
  recommendedTools: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
});
export type StagerowTask = typeof StagerowTask.Type;

export const StagerowPlan = Schema.Struct({
  title: TrimmedNonEmptyString,
  summary: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  tasks: Schema.Array(StagerowTask).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(STAGEROW_MAX_TASKS),
  ),
});
export type StagerowPlan = typeof StagerowPlan.Type;

export const StagerowInterfaceContract = Schema.Struct({
  name: TrimmedNonEmptyString,
  description: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
});
export type StagerowInterfaceContract = typeof StagerowInterfaceContract.Type;

/** What an agent reports, as a fenced `stagerow-report` block, when its task ends. */
export const StagerowTaskReport = Schema.Struct({
  status: Schema.Literals(["completed", "blocked"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("completed" as const)),
  ),
  summary: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  files: Strings,
  assets: Strings,
  interfaces: Schema.Array(StagerowInterfaceContract).pipe(
    Schema.withDecodingDefault(Effect.succeed([])),
  ),
  decisions: Strings,
});
export type StagerowTaskReport = typeof StagerowTaskReport.Type;

export const StagerowManifestEntry = Schema.Struct({
  taskId: StagerowTaskId,
  title: TrimmedNonEmptyString,
  department: TrimmedNonEmptyString,
  status: Schema.Literals(["awaiting_approval", "done"]),
  summary: Schema.String,
  files: Schema.Array(Schema.String),
  assets: Schema.Array(Schema.String),
  interfaces: Schema.Array(StagerowInterfaceContract),
  decisions: Schema.Array(Schema.String),
  /** False when the agent left no readable report and this was rebuilt from its thread. */
  reported: Schema.Boolean,
  completedAt: IsoDateTime,
});
export type StagerowManifestEntry = typeof StagerowManifestEntry.Type;

/** The shared context every agent reads. Safe to commit: it names no thread or machine. */
export const StagerowManifest = Schema.Struct({
  version: Schema.Literal(1),
  project: TrimmedNonEmptyString,
  summary: Schema.String,
  updatedAt: IsoDateTime,
  tasks: Schema.Array(StagerowManifestEntry),
});
export type StagerowManifest = typeof StagerowManifest.Type;

export const StagerowTokenUsage = Schema.Struct({
  inputTokens: NonNegativeInt,
  outputTokens: NonNegativeInt,
});
export type StagerowTokenUsage = typeof StagerowTokenUsage.Type;

/** One launch of a task. Saved before the launch, so a retry after a crash reuses its ids. */
export const StagerowTaskRun = Schema.Struct({
  state: Schema.Literals(["launching", "running", "awaiting_approval", "done", "failed"]),
  attempt: NonNegativeInt,
  threadId: ThreadId,
  commandId: CommandId,
  /** The message whose turn ends this attempt; a change request replaces it. */
  messageId: MessageId,
  /** The message sends to the task's existing thread instead of starting one. */
  followUp: Schema.Boolean,
  /** Only until the message is sent. */
  prompt: Schema.String,
  modelSelection: ModelSelection,
  startedAt: IsoDateTime,
  endedAt: Schema.NullOr(IsoDateTime),
  error: Schema.NullOr(Schema.String),
  files: Schema.Array(Schema.String),
  usage: Schema.NullOr(StagerowTokenUsage),
});
export type StagerowTaskRun = typeof StagerowTaskRun.Type;

export const StagerowRun = Schema.Struct({
  id: TrimmedNonEmptyString,
  status: Schema.Literals(["running", "paused", "completed"]),
  startedAt: IsoDateTime,
  endedAt: Schema.NullOr(IsoDateTime),
  tasks: Schema.Record(Schema.String, StagerowTaskRun),
});
export type StagerowRun = typeof StagerowRun.Type;

/** A finished attempt, kept across runs and plans for the usage panel. */
export const StagerowActivity = Schema.Struct({
  runId: TrimmedNonEmptyString,
  taskId: StagerowTaskId,
  taskTitle: Schema.String,
  threadId: ThreadId,
  instanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
  outcome: Schema.Literals(["done", "failed"]),
  durationMs: NonNegativeInt,
  usage: Schema.NullOr(StagerowTokenUsage),
  endedAt: IsoDateTime,
});
export type StagerowActivity = typeof StagerowActivity.Type;

/** Where a version's project files are kept in Git, or why they are not. */
export const StagerowSnapshot = Schema.Union([
  Schema.Struct({ saved: Schema.Literal(true), ref: TrimmedNonEmptyString }),
  Schema.Struct({
    saved: Schema.Literal(false),
    reason: Schema.Literals(["no_git", "too_large", "submodules", "failed"]),
  }),
]);
export type StagerowSnapshot = typeof StagerowSnapshot.Type;

export const StagerowSnapshotInput = Schema.Struct({ projectId: ProjectId, version: PositiveInt });
export type StagerowSnapshotInput = typeof StagerowSnapshotInput.Type;

/** A copy of a finished version's files, apart from the project, to look at and test. */
export const StagerowSnapshotFiles = Schema.Union([
  Schema.Struct({
    opened: Schema.Literal(true),
    /** Stands in for the project folder. The server removes it in time; asking again remakes it. */
    root: TrimmedNonEmptyString,
    /** An iPhone or Mac app is among the files. It cannot be built from here. */
    hasAppleApp: Schema.Boolean,
  }),
  Schema.Struct({
    opened: Schema.Literal(false),
    reason: Schema.Literals(["missing", "too_large", "failed"]),
  }),
]);
export type StagerowSnapshotFiles = typeof StagerowSnapshotFiles.Type;

export const StagerowVersion = Schema.Struct({
  number: PositiveInt,
  /** What the user calls it. Null reads as "Version 1". */
  name: Schema.NullOr(TrimmedNonEmptyString),
  /** What the user asked for, in their words. Null where nobody kept them. */
  request: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(IsoDateTime),
  /** Null for the version being worked on, which is always the last. */
  finishedAt: Schema.NullOr(IsoDateTime),
  snapshot: Schema.NullOr(StagerowSnapshot),
});
export type StagerowVersion = typeof StagerowVersion.Type;

/** What a project is on until it starts another, including one from before there were versions. */
export const STAGEROW_FIRST_VERSION: StagerowVersion = {
  number: 1,
  name: null,
  request: null,
  startedAt: null,
  finishedAt: null,
  snapshot: null,
};

/** Everything the studio needs to redraw and resume a project. */
export const StagerowBoard = Schema.Struct({
  version: Schema.Literal(1),
  orchestrator: Schema.NullOr(
    Schema.Struct({
      threadId: ThreadId,
      modelSelection: ModelSelection,
      /** The assistant message `plan` came from, so the same answer is not applied twice. */
      appliedMessageId: Schema.NullOr(MessageId),
    }),
  ),
  plan: Schema.NullOr(StagerowPlan),
  assignments: Schema.Record(Schema.String, ModelSelection),
  /** Gates the user switched, which win over the plan's own. */
  gates: Schema.Record(Schema.String, Schema.Boolean),
  runtimeMode: RuntimeMode,
  run: Schema.NullOr(StagerowRun),
  activity: Schema.Array(StagerowActivity),
  versions: Schema.Array(StagerowVersion).pipe(
    Schema.withDecodingDefault(Effect.succeed([STAGEROW_FIRST_VERSION])),
  ),
});
export type StagerowBoard = typeof StagerowBoard.Type;

/** A finished version as it was left, at `stagerowVersionPath`. Never written again. */
export const StagerowVersionRecord = Schema.Struct({
  version: Schema.Literal(1),
  number: PositiveInt,
  board: StagerowBoard,
  manifest: Schema.NullOr(StagerowManifest),
});
export type StagerowVersionRecord = typeof StagerowVersionRecord.Type;

export const STAGEROW_NOTE_COLORS = ["yellow", "pink", "blue", "green", "purple"] as const;
export const STAGEROW_NOTE_MAX_LENGTH = 4_000;

export const StagerowNote = Schema.Struct({
  id: TrimmedNonEmptyString,
  /** Where its top left corner is, from the top left of the plan. */
  x: Schema.Finite,
  y: Schema.Finite,
  text: Schema.String,
  color: Schema.Literals(STAGEROW_NOTE_COLORS),
  /** Whether the orchestrator is given it. Private until the user says otherwise. */
  shared: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  createdAt: IsoDateTime,
});
export type StagerowNote = typeof StagerowNote.Type;

/** At `stagerowNotesPath`. */
export const StagerowNotes = Schema.Struct({
  version: Schema.Literal(1),
  notes: Schema.Array(StagerowNote),
});
export type StagerowNotes = typeof StagerowNotes.Type;
