import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { StagerowTokenUsage } from "@t3tools/contracts/stagerow";

import { parseTaskReport, workspacePaths } from "./manifest.ts";

/** The slices of a thread that say how an attempt went. */
export const THREAD_RESULT_FIELDS = [
  "runs",
  "attempts",
  "providerTurns",
  "messages",
  "turnItems",
  "checkpoints",
] as const;

export type ThreadResultSource = Pick<
  OrchestrationV2ThreadProjection,
  (typeof THREAD_RESULT_FIELDS)[number]
>;

export interface ThreadResult {
  readonly status: "completed" | "failed" | "interrupted";
  readonly report: ReturnType<typeof parseTaskReport>;
  readonly lastMessage: string;
  readonly files: ReadonlyArray<string>;
  /** Everything that changed in the workspace meanwhile, which other agents may have done. */
  readonly checkpointFiles: ReadonlyArray<string>;
  readonly usage: StagerowTokenUsage | null;
}

/**
 * How the work that `messageId` started ended, counting later turns the user added in the same
 * thread. Null while any of it is still open or the message has not been accepted.
 */
export function readThreadResult(
  source: ThreadResultSource,
  messageId: MessageId,
  workspaceRoot: string,
): ThreadResult | null {
  const first = source.runs.find((run) => run.userMessageId === messageId);
  if (first === undefined) return null;
  const runs = source.runs
    .filter((run) => run.ordinal >= first.ordinal)
    .sort((a, b) => a.ordinal - b.ordinal);
  const last = runs.at(-1) ?? first;
  if (
    runs.some(
      ({ status }) =>
        status !== "completed" &&
        status !== "interrupted" &&
        status !== "failed" &&
        status !== "cancelled" &&
        status !== "rolled_back",
    )
  )
    return null;
  const runIds = new Set<string>(runs.map((run) => run.id));
  const inRuns = ({ runId }: { readonly runId: string | null }) =>
    runId !== null && runIds.has(runId);
  const replies = source.messages.filter(
    (message) => message.role === "assistant" && inRuns(message) && message.text.trim() !== "",
  );
  // A provider can add a short closing line after the message that holds the report.
  const report =
    [...replies]
      .reverse()
      .map((message) => parseTaskReport(message.text))
      .find((parsed) => parsed !== null) ?? null;
  const changed = source.turnItems.flatMap((item) =>
    item.type !== "file_change" || !inRuns(item)
      ? []
      : item.changes === undefined
        ? [item.fileName]
        : item.changes.map((change) => change.path),
  );
  const attemptIds = new Set<string>(
    source.attempts.filter((attempt) => runIds.has(attempt.runId)).map((attempt) => attempt.id),
  );
  const usages = source.providerTurns.flatMap((turn) =>
    turn.runAttemptId !== null &&
    attemptIds.has(turn.runAttemptId) &&
    turn.turnTokenUsage !== undefined &&
    turn.turnTokenUsage.usageStatus !== "unavailable"
      ? [turn.turnTokenUsage]
      : [],
  );
  return {
    status:
      last.status === "completed"
        ? "completed"
        : last.status === "failed"
          ? "failed"
          : "interrupted",
    report,
    lastMessage: replies.at(-1)?.text ?? "",
    files: workspacePaths([...changed, ...(report?.files ?? [])], workspaceRoot),
    checkpointFiles: workspacePaths(
      source.checkpoints.filter(inRuns).flatMap(({ files }) => files.map((file) => file.path)),
      workspaceRoot,
    ),
    usage:
      usages.length === 0
        ? null
        : {
            inputTokens: usages.reduce((sum, usage) => sum + (usage.inputTokens ?? 0), 0),
            outputTokens: usages.reduce((sum, usage) => sum + (usage.outputTokens ?? 0), 0),
          },
  };
}
