import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  CommandId,
  IsoDateTime,
  MessageId,
  NonNegativeInt,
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
});
export type StagerowBoard = typeof StagerowBoard.Type;
