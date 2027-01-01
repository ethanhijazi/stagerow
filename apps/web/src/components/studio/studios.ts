import {
  createStagerowController,
  type StagerowController,
  type StagerowState,
} from "@t3tools/client-runtime/stagerow/controller";
import type { NotesState } from "@t3tools/client-runtime/stagerow/notes";
import { type BoardChange, isRunOpen } from "@t3tools/client-runtime/stagerow/engine";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { useSyncExternalStore } from "react";

import { rememberKnownStudio } from "./knownStudios";
import { createStudioPorts } from "./studioPorts";

const LAST_PROJECT_KEY = "stagerow:last-project:v1";
const OPEN_RUNS_KEY = "stagerow:open-runs:v1";

type StudioProject = Pick<EnvironmentProject, "environmentId" | "id" | "title" | "workspaceRoot">;

export const studioKey = (project: Pick<StudioProject, "environmentId" | "id">) =>
  `${project.environmentId}:${project.id}`;

/** The project the studio opens when its address names none. */
const lastStudioKey = () => localStorage.getItem(LAST_PROJECT_KEY);
export const rememberStudio = (key: string) => localStorage.setItem(LAST_PROJECT_KEY, key);

/** The project the studio shows for its address. */
export function shownStudioProject(
  projects: ReadonlyArray<EnvironmentProject>,
  search: { readonly env?: string | undefined; readonly project?: string | undefined },
): EnvironmentProject | undefined {
  const listed = projects.filter((project) => project.isScratch !== true);
  const wanted = search.project === undefined ? lastStudioKey() : `${search.env}:${search.project}`;
  return listed.find((project) => studioKey(project) === wanted) ?? listed[0];
}

function readOpenRuns(): ReadonlyArray<string> {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(OPEN_RUNS_KEY) ?? "[]");
    return Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : [];
  } catch {
    return [];
  }
}

/** Remembered so a reload on any page carries on with the run. */
function rememberOpenRun(key: string, open: boolean) {
  const keys = readOpenRuns();
  if (keys.includes(key) === open) return;
  try {
    localStorage.setItem(
      OPEN_RUNS_KEY,
      JSON.stringify(open ? [...keys, key] : keys.filter((other) => other !== key)),
    );
  } catch {
    // The run still goes on in this window, and the next visit to the studio finds it.
  }
}

// Kept for the life of the page: a run goes on while the user is elsewhere in the app.
const studios = new Map<string, { controller: StagerowController; workspaceRoot: string }>();
const boardListeners = new Set<() => void>();

export function studioFor(project: StudioProject): StagerowController {
  const key = studioKey(project);
  const known = studios.get(key);
  if (known?.workspaceRoot === project.workspaceRoot) return known.controller;
  // The project moved to another folder, which has its own board.
  known?.controller.dispose();
  const controller = createStagerowController(createStudioPorts(project));
  controller.subscribe(() => {
    for (const listener of boardListeners) listener();
    const { board, phase } = controller.getState();
    if (phase !== "ready") return;
    if (board.orchestrator !== null || board.plan !== null) rememberKnownStudio(key);
    rememberOpenRun(key, isRunOpen(board) || (board.orchestrator !== null && board.plan === null));
  });
  studios.set(key, { controller, workspaceRoot: project.workspaceRoot });
  void controller.refresh();
  return controller;
}

const subscribeBoards = (listener: () => void) => {
  boardListeners.add(listener);
  return () => void boardListeners.delete(listener);
};

/** Picks up runs that were open when the page last closed. */
export function resumeOpenRuns(projects: ReadonlyArray<StudioProject>) {
  const open = new Set(readOpenRuns());
  if (open.size === 0) return;
  for (const project of projects) if (open.has(studioKey(project))) studioFor(project);
}

/** Another window or device may have changed the files meanwhile. */
export function refreshStudios() {
  for (const { controller } of studios.values()) void controller.refresh();
}

/** The project's board if this window has it open or keeps its run going. Never opens it. */
export const useOpenedBoard = (key: string): StagerowBoard | null =>
  useSyncExternalStore(subscribeBoards, () => {
    const state = studios.get(key)?.controller.getState();
    return state?.phase === "ready" ? state.board : null;
  });

export const useStudioState = (controller: StagerowController): StagerowState =>
  useSyncExternalStore(controller.subscribe, controller.getState);

const noNotes = () => null;
const neverChanges = () => () => {};

/** The sticky notes of the version being worked on, or null without a controller to change them. */
export const useStudioNotes = (controller: StagerowController | null): NotesState | null =>
  useSyncExternalStore(
    controller?.notes.subscribe ?? neverChanges,
    controller?.notes.getState ?? noNotes,
  );

/** A failed save shows as the studio's error, so callers have nothing to handle. */
export const applyChange = (controller: StagerowController, change: BoardChange) =>
  void controller.change(change).catch(() => undefined);
