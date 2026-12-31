import { useAtomValue } from "@effect/atom-react";
import {
  parseBoardFile,
  unmarkedBoardThreads,
} from "@t3tools/client-runtime/stagerow/agent-threads";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { STAGEROW_BOARD_PATH, type StagerowBoard } from "@t3tools/contracts/stagerow";
import { useLocation } from "@tanstack/react-router";

import { useAgentThreadShells, useProjects } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import {
  isStudioRead,
  knownStudiosAtom,
  rememberKnownStudio,
  rememberUnmarkedAgentThreads,
} from "./knownStudios";
import { createStudioPorts } from "./studioPorts";
import { shownStudioProject, studioKey, useOpenedBoard } from "./studios";

/** The projects the team works in, and the one whose studio is on screen. */
export function useStudioProjects(): {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly currentKey: string | null;
} {
  const projects = useProjects();
  const known = useAtomValue(knownStudiosAtom);
  // Another device may have started a team since this browser looked for boards.
  const teamKeys = new Set(
    useAgentThreadShells().map((thread) =>
      studioKey({ environmentId: thread.environmentId, id: thread.projectId }),
    ),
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
    if (looked.has(key) || isStudioRead(key)) continue;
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
      if (board === null) continue;
      rememberKnownStudio(key);
      const unmarked = unmarkedBoardThreads(board);
      if (unmarked !== null) rememberUnmarkedAgentThreads(key, unmarked);
    } catch {
      // Out of reach for now. The next change to the project list tries again.
      looked.delete(key);
    }
  }
}

/**
 * The project's board to look at, without opening its studio, which would carry on its run here.
 * Null when it has none, undefined while that is not known.
 */
export function useBoardPreview(project: EnvironmentProject): StagerowBoard | null | undefined {
  const opened = useOpenedBoard(studioKey(project));
  const { data } = useEnvironmentQuery(
    opened === null
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: {
            cwd: project.workspaceRoot,
            relativePath: STAGEROW_BOARD_PATH,
            allowMissing: true,
          },
        })
      : null,
  );
  if (opened !== null) return opened;
  if (data === null) return undefined;
  return data.exists === false ? null : (parseBoardFile(data.contents) ?? undefined);
}
