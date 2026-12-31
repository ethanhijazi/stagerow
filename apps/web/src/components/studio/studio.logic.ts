import { isRunOpen, planStages, unassignedTasks } from "@t3tools/client-runtime/stagerow/engine";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { StagerowBoard, StagerowPlan, StagerowTask } from "@t3tools/contracts/stagerow";

import type { ProviderInstanceEntry } from "../../providerInstances";

export const CARD_WIDTH = 228;
export const CARD_HEIGHT = 140;
const COLUMN_GAP = 60;
const ROW_GAP = 28;
const PADDING = 24;
/** Room above the cards for the stage labels. */
const LABEL_HEIGHT = 32;
/** The row a line takes through a stage it only passes. */
const LANE_HEIGHT = 8;

export interface PlacedTask {
  readonly task: StagerowTask;
  readonly x: number;
  readonly y: number;
}

export interface BoardLayout {
  readonly width: number;
  readonly height: number;
  readonly stages: ReadonlyArray<{ readonly x: number }>;
  readonly cards: ReadonlyArray<PlacedTask>;
  readonly links: ReadonlyArray<{
    readonly from: StagerowTask["id"];
    readonly to: StagerowTask["id"];
    readonly path: string;
  }>;
}

interface Slot {
  readonly task: StagerowTask | null;
  readonly height: number;
  /** Keys of the slots in the stage before that lead here. */
  readonly sources: ReadonlyArray<string>;
}

/**
 * Stages run left to right, each centered against the tallest. A line that skips a stage gets its
 * own row there, so it never disappears behind a card it has nothing to do with.
 */
export function boardLayout(plan: StagerowPlan): BoardLayout {
  const stages = planStages(plan);
  const stageOf = new Map(
    stages.flatMap((stage, index) => stage.map((task) => [task.id, index] as const)),
  );
  const laneKey = (id: string, stage: number) => `${id}@${stage}`;
  const slotKey = (id: StagerowTask["id"], stage: number) =>
    stageOf.get(id) === stage ? id : laneKey(id, stage);
  const slots = stages.map((stage, index) => {
    const column = new Map<string, Slot>();
    for (const task of stage)
      column.set(task.id, {
        task,
        height: CARD_HEIGHT,
        sources: task.dependsOn.map((id) => slotKey(id, index - 1)),
      });
    return column;
  });
  for (const task of plan.tasks) {
    const end = stageOf.get(task.id) ?? 0;
    for (const id of task.dependsOn) {
      for (let stage = (stageOf.get(id) ?? end) + 1; stage < end; stage += 1)
        slots[stage]?.set(laneKey(id, stage), {
          task: null,
          height: LANE_HEIGHT,
          sources: [slotKey(id, stage - 1)],
        });
    }
  }

  const heightOf = (column: ReadonlyMap<string, Slot>) =>
    [...column.values()].reduce((sum, slot) => sum + slot.height + ROW_GAP, -ROW_GAP);
  const tallest = Math.max(...slots.map(heightOf));
  const xOf = (stage: number) => PADDING + stage * (CARD_WIDTH + COLUMN_GAP);
  const centers = new Map<string, number>();
  const cards: PlacedTask[] = [];
  slots.forEach((column, stage) => {
    // Each slot sits near what leads to it, so fewer lines cross.
    const pull = ({ sources }: Slot) =>
      sources.reduce((sum, key) => sum + (centers.get(key) ?? 0), 0) / Math.max(1, sources.length);
    let y = PADDING + LABEL_HEIGHT + (tallest - heightOf(column)) / 2;
    for (const [key, slot] of [...column].sort(([, a], [, b]) => pull(a) - pull(b))) {
      if (slot.task !== null) cards.push({ task: slot.task, x: xOf(stage), y });
      centers.set(key, y + slot.height / 2);
      y += slot.height + ROW_GAP;
    }
  });

  const linkPath = (from: StagerowTask["id"], to: StagerowTask) => {
    const start = stageOf.get(from);
    const end = stageOf.get(to.id);
    if (start === undefined || end === undefined) return [];
    let y = centers.get(from) ?? 0;
    let path = `M${xOf(start) + CARD_WIDTH} ${y}`;
    for (let stage = start + 1; stage <= end; stage += 1) {
      const nextY = centers.get(stage === end ? to.id : laneKey(from, stage)) ?? y;
      const x = xOf(stage);
      const middle = x - COLUMN_GAP / 2;
      path += `C${middle} ${y} ${middle} ${nextY} ${x} ${nextY}`;
      if (stage < end) path += `H${x + CARD_WIDTH}`;
      y = nextY;
    }
    return [{ from, to: to.id, path }];
  };

  return {
    width: xOf(stages.length - 1) + CARD_WIDTH + PADDING,
    height: PADDING * 2 + LABEL_HEIGHT + tallest,
    stages: stages.map((_, stage) => ({ x: xOf(stage) })),
    cards,
    links: plan.tasks.flatMap((task) => task.dependsOn.flatMap((id) => linkPath(id, task))),
  };
}

/** The task with everything it depends on and everything that depends on it. */
export function relatedTasks(plan: StagerowPlan, taskId: string): ReadonlySet<string> {
  const related = new Set([taskId]);
  const walk = (start: string, next: (id: string) => ReadonlyArray<string>) => {
    const queue = [...next(start)];
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (related.has(id)) continue;
      related.add(id);
      queue.push(...next(id));
    }
  };
  walk(taskId, (id) => plan.tasks.find((task) => task.id === id)?.dependsOn ?? []);
  walk(taskId, (id) =>
    plan.tasks.filter((task) => task.dependsOn.some((other) => other === id)).map(({ id }) => id),
  );
  return related;
}

const DEPARTMENT_HUES = [255, 155, 60, 325, 200, 95, 290, 25] as const;

/** One hue per department, in plan order, shared by every card of that department. */
export function departmentHues(plan: StagerowPlan): ReadonlyMap<string, number> {
  const hues = new Map<string, number>();
  for (const { department } of plan.tasks) {
    const key = department.toLowerCase();
    if (!hues.has(key))
      hues.set(key, DEPARTMENT_HUES[hues.size % DEPARTMENT_HUES.length] ?? DEPARTMENT_HUES[0]);
  }
  return hues;
}

/** How a selection reads on screen, also when its provider or model is gone. */
export function describeSelection(
  entries: ReadonlyArray<ProviderInstanceEntry>,
  selection: ModelSelection,
) {
  const entry = entries.find((candidate) => candidate.instanceId === selection.instanceId) ?? null;
  const model = entry?.models.find((candidate) => candidate.slug === selection.model) ?? null;
  return { entry, name: model?.shortName ?? model?.name ?? selection.model };
}

export const sameModel = (a: ModelSelection | null, b: ModelSelection): boolean =>
  a !== null && a.instanceId === b.instanceId && a.model === b.model;

export type GuideStep =
  | "connect"
  | "describe"
  | "change"
  | "planning"
  | "review"
  | "staff"
  | "unstaffed"
  | "ready"
  | "running"
  | "done"
  | "test";

/** Where the walkthrough stands, read off the studio so a reload lands on the same step. */
export function guideStep(input: {
  readonly view: "plan" | "staff" | "run" | "test";
  readonly board: StagerowBoard;
  /** The user is writing a brief, the first or a new one. */
  readonly briefing: boolean;
  /** The version the brief or plan is for. */
  readonly version: number;
  readonly noAgent: boolean;
}): GuideStep {
  const { board, view } = input;
  if (view === "test") return "test";
  if (view === "run" && board.run !== null) return isRunOpen(board) ? "running" : "done";
  if (input.noAgent) return "connect";
  if (view === "plan")
    return input.briefing
      ? input.version > 1
        ? "change"
        : "describe"
      : board.plan === null
        ? "planning"
        : "review";
  if (view === "staff") return "staff";
  return unassignedTasks(board).length > 0 ? "unstaffed" : "ready";
}
