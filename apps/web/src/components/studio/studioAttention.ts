import { currentVersion, isRunOpen, taskRunOf } from "@t3tools/client-runtime/stagerow/engine";
import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { isStagerowOrchestratorThreadId, type StagerowBoard } from "@t3tools/contracts/stagerow";

import type { StudioSearch } from "./studioSearch";

export interface StudioAttention {
  readonly kind: "answer" | "approval" | "failed" | "reply";
  /** The task or chat that waits. */
  readonly title: string;
  /** Where the user deals with it: on the board, or in a chat the board no longer shows. */
  readonly open: Pick<StudioSearch, "view" | "task"> | { readonly threadId: ThreadId };
}

const ORDER = ["answer", "approval", "failed", "reply"] as const;

const isOrchestrator = (thread: EnvironmentThreadShell) =>
  isStagerowOrchestratorThreadId(thread.id) || thread.title === "Orchestrator";

/**
 * The most pressing thing a studio waits on the user for, since its chats are in no thread list.
 * `threads` are the project's studio threads. `board` is null while this window has not opened it,
 * so only what the threads themselves say is known.
 */
export function studioAttention(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  board: StagerowBoard | null,
): StudioAttention | null {
  // A new plan replaces the orchestrator, and the old one's last words with it.
  const orchestrator = threads
    .filter(isOrchestrator)
    .reduce<EnvironmentThreadShell | null>(
      (newest, thread) =>
        newest === null || thread.createdAt > newest.createdAt ? thread : newest,
      null,
    );
  const openThread = (threadId: ThreadId): StudioAttention["open"] => {
    const planner = board === null ? orchestrator?.id : board.orchestrator?.threadId;
    if (planner === threadId) return { view: "plan" };
    const task = board?.plan?.tasks.find(({ id }) => taskRunOf(board, id)?.threadId === threadId);
    return task === undefined ? { threadId } : { view: "run", task: task.id };
  };
  // Starting a version leaves what went wrong before it behind.
  const since = board === null ? null : currentVersion(board).startedAt;
  const found: StudioAttention[] = [];
  const add = (kind: StudioAttention["kind"], thread: EnvironmentThreadShell) =>
    found.push({ kind, title: thread.title, open: openThread(thread.id) });
  for (const thread of threads) {
    const status = resolveThreadListRowStatus(thread);
    if (["input", "action", "request", "approval"].includes(status)) add("answer", thread);
    // Opening the chat or its task counts as having seen it.
    else if (
      hasUnseenRunFailure(thread) &&
      (since === null || thread === orchestrator || thread.createdAt > since)
    )
      add("failed", thread);
    // Planning is a conversation: its reply is a plan to look at, or a question.
    else if (
      thread === orchestrator &&
      !threadRuntimeIsActive(thread.runtime) &&
      thread.latestRun?.status === "completed" &&
      (!thread.lastVisitedAt || hasUnseenCompletion(thread))
    )
      add("reply", thread);
  }
  if (board !== null && isRunOpen(board)) {
    for (const task of board.plan?.tasks ?? []) {
      const state = taskRunOf(board, task.id)?.state;
      if (state === "awaiting_approval" || state === "failed")
        found.push({
          kind: state === "failed" ? "failed" : "approval",
          title: task.title,
          open: { view: "run", task: task.id },
        });
    }
  }
  return (
    ORDER.map((kind) => found.find((item) => item.kind === kind)).find(
      (item) => item !== undefined,
    ) ?? null
  );
}
