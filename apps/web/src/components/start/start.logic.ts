import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { getThreadSortTimestamp } from "@t3tools/client-runtime/state/thread-sort";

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
