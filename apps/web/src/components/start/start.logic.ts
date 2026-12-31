import { isRunOpen, taskStatus, unassignedTasks } from "@t3tools/client-runtime/stagerow/engine";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { getThreadSortTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";

import type { StudioView } from "../studio/studioSearch";

export interface RecentProject {
  readonly project: EnvironmentProject;
  /** When the user last wrote in it, or when it was added or changed if they never did. */
  readonly usedAt: string;
}

/** The projects the user worked in last, newest first. */
export function recentProjects(
  projects: ReadonlyArray<EnvironmentProject>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  limit: number,
): ReadonlyArray<RecentProject> {
  const keyOf = (environmentId: string, projectId: string) => `${environmentId}\n${projectId}`;
  const latest = new Map<string, number>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const key = keyOf(thread.environmentId, thread.projectId);
    const at = getThreadSortTimestamp(thread, "updated_at");
    if (Number.isFinite(at)) latest.set(key, Math.max(at, latest.get(key) ?? at));
  }
  return projects
    .filter((project) => project.isScratch !== true && project.archivedAt == null)
    .map((project) => ({
      project,
      at:
        latest.get(keyOf(project.environmentId, project.id)) ??
        (Date.parse(project.updatedAt) || 0),
    }))
    .toSorted(
      (left, right) => right.at - left.at || left.project.title.localeCompare(right.project.title),
    )
    .slice(0, limit)
    .map(({ project, at }) => ({ project, usedAt: new Date(at).toISOString() }));
}

/** A path as people say it: the home folder is `~`. */
export const homeRelativePath = (path: string): string =>
  path.replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root|[a-zA-Z]:\\Users\\[^\\]+)(?=[\\/]|$)/, "~");

export interface ProjectProgress {
  /** Where the project goes on. */
  readonly stage: StudioView;
  readonly state:
    | "unplanned"
    | "planning"
    | "unstaffed"
    | "ready"
    | "running"
    | "paused"
    | "approval"
    | "failed"
    | "done";
  readonly done: number;
  readonly total: number;
}

/** What comes next on a project, read off its board. Null stands for a project without one. */
export function projectProgress(board: StagerowBoard | null): ProjectProgress {
  const at = (
    stage: StudioView,
    state: ProjectProgress["state"],
    done = 0,
    total = 0,
  ): ProjectProgress => ({ stage, state, done, total });
  if (board === null || board.plan === null)
    return at("plan", (board?.orchestrator ?? null) === null ? "unplanned" : "planning");
  const statuses = board.plan.tasks.map((task) => taskStatus(board, task));
  const done = statuses.filter((status) => status === "done").length;
  const total = statuses.length;
  if (board.run === null)
    return unassignedTasks(board).length > 0
      ? at("staff", "unstaffed", done, total)
      : at("run", "ready", done, total);
  if (!isRunOpen(board)) return at("test", "done", done, total);
  if (statuses.includes("failed")) return at("run", "failed", done, total);
  if (statuses.includes("awaiting_approval")) return at("run", "approval", done, total);
  return at("run", board.run.status === "paused" ? "paused" : "running", done, total);
}
