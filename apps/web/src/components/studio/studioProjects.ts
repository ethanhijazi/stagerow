import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { STAGEROW_BOARD_PATH } from "@t3tools/contracts/stagerow";
import { useLocation } from "@tanstack/react-router";

import { useProjects, useQuietThreadShells } from "../../state/entities";
import { isKnownStudio, rememberKnownStudio, useKnownStudios } from "./knownStudios";
import { createStudioPorts, STUDIO_THREAD_GROUP } from "./studioPorts";
import { shownStudioProject, studioKey } from "./studios";

/** The projects the team works in, and the one whose studio is on screen. */
export function useStudioProjects(): {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly currentKey: string | null;
} {
  const projects = useProjects();
  const known = useKnownStudios();
  // Another device may have started a team since this browser looked for boards.
  const teamKeys = new Set(
    useQuietThreadShells()
      .filter((thread) => thread.group?.id === STUDIO_THREAD_GROUP.id)
      .map((thread) => studioKey({ environmentId: thread.environmentId, id: thread.projectId })),
  );
  const search = useLocation({
    select: (location): { env?: string | undefined; project?: string | undefined } | null =>
      /^\/studio\/?$/.test(location.pathname) ? location.search : null,
  });
  const current = search === null ? undefined : shownStudioProject(projects, search);
  const currentKey = current === undefined ? null : studioKey(current);
  return {
    projects: projects
      .filter((project) => {
        const key = studioKey(project);
        if (key === currentKey) return true;
        if (project.isScratch === true || project.archivedAt != null) return false;
        return known.has(key) || teamKeys.has(key);
      })
      // Newest first, and never reordered by use, so a project keeps its place.
      .toSorted(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || left.title.localeCompare(right.title),
      ),
    currentKey,
  };
}

const looked = new Set<string>();

/**
 * Finds boards this browser has not met, made on another device or before it kept a list. Each
 * project is read once per page load, and never again once its board is found.
 */
export function findStudioProjects(projects: ReadonlyArray<EnvironmentProject>) {
  const byEnvironment = new Map<string, EnvironmentProject[]>();
  for (const project of projects) {
    const key = studioKey(project);
    if (project.isScratch === true || project.archivedAt != null) continue;
    if (looked.has(key) || isKnownStudio(key)) continue;
    looked.add(key);
    const queue = byEnvironment.get(project.environmentId);
    if (queue) queue.push(project);
    else byEnvironment.set(project.environmentId, [project]);
  }
  for (const queue of byEnvironment.values()) void findBoards(queue);
}

/** One at a time, so many projects never crowd out the user's own requests. */
async function findBoards(projects: ReadonlyArray<EnvironmentProject>) {
  for (const project of projects) {
    const key = studioKey(project);
    try {
      const board = await createStudioPorts(project).readFile(STAGEROW_BOARD_PATH);
      if (board !== null) rememberKnownStudio(key);
    } catch {
      // Out of reach for now. The next change to the project list tries again.
      looked.delete(key);
    }
  }
}
