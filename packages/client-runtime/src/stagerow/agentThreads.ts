import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { isStagerowAgentThreadId, StagerowBoard } from "@t3tools/contracts/stagerow";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const decodeBoard = Schema.decodeUnknownOption(Schema.fromJsonString(StagerowBoard));

/**
 * Threads studios started before their ids said so, by the project's `environmentId:projectId`.
 * A project is listed once its board has been read.
 */
export type UnmarkedAgentThreads = ReadonlyMap<string, ReadonlySet<string>>;

/** The board in a board file, or null when the file cannot be read. */
export const parseBoardFile = (contents: string): StagerowBoard | null =>
  Option.getOrNull(decodeBoard(contents));

/** The unmarked threads a board file still names, or null when the file cannot be read. */
export function unmarkedBoardThreads(contents: string): ReadonlyArray<ThreadId> | null {
  const board = parseBoardFile(contents);
  if (board === null) return null;
  const ids = new Set([
    ...(board.orchestrator === null ? [] : [board.orchestrator.threadId]),
    ...Object.values(board.run?.tasks ?? {}).map((run) => run.threadId),
    ...board.activity.map((entry) => entry.threadId),
  ]);
  return [...ids].filter((id) => !isStagerowAgentThreadId(id));
}

// A board forgets a replaced orchestrator and a build fix. Both kept these fixed titles, which the
// studio alone gave out: a chat the user starts is named after its first message.
const FORGOTTEN_TITLES: ReadonlySet<string> = new Set(["Orchestrator", "Fix the build"]);
/** Every thread the studio started later has a marked id, so titles stop counting here. */
const TITLES_COUNT_UNTIL = Date.parse("2027-01-15T00:00:00Z");

/** Whether the studio started this thread, rather than the user or another agent. */
export function isAgentThread(
  environmentId: string,
  thread: Pick<
    OrchestrationV2ThreadShell,
    "id" | "projectId" | "title" | "forkedFrom" | "createdAt"
  >,
  unmarked: UnmarkedAgentThreads,
): boolean {
  if (isStagerowAgentThreadId(thread.id)) return true;
  if (unmarked.size === 0) return false;
  const known = unmarked.get(`${environmentId}:${thread.projectId}`);
  if (known === undefined) return false;
  return (
    known.has(thread.id) ||
    (FORGOTTEN_TITLES.has(thread.title) &&
      thread.forkedFrom === null &&
      DateTime.toEpochMillis(thread.createdAt) < TITLES_COUNT_UNTIL)
  );
}
