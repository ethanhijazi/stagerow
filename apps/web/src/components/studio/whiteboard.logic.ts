import type { StagerowNote } from "@t3tools/contracts/stagerow";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type Rect = Point & Size;

/** What of the board is on screen: a point `p` of it is drawn at `x + p.x * scale`. */
export interface BoardView extends Point {
  readonly scale: number;
}

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 2;
/** Cards are still readable at this size, so a big plan opens no smaller. */
const MIN_OPENING_SCALE = 0.7;
/** Room left around what is fitted, with the toolbar under it. */
const MARGIN = 12;
const TOOLBAR = 60;
/** How much of the board always stays on screen. */
const KEEP = 96;

export const NOTE_WIDTH = 208;
const NOTE_MIN_HEIGHT = 112;

/** Close enough to place and frame notes by; the real height comes from the text's own layout. */
export function noteRect({ x, y, text }: Pick<StagerowNote, "x" | "y" | "text">): Rect {
  const lines = text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 24)), 0);
  return { x, y, width: NOTE_WIDTH, height: Math.max(NOTE_MIN_HEIGHT, 52 + lines * 20) };
}

function union(rects: ReadonlyArray<Rect>): Rect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function frame(rect: Rect, screen: Size, minScale: number): BoardView {
  const width = Math.max(1, screen.width - MARGIN * 2);
  const height = Math.max(1, screen.height - MARGIN - TOOLBAR);
  const scale = clamp(Math.min(width / rect.width, height / rect.height), minScale, 1);
  // Centered where there is room, from the start where there is not.
  const at = (start: number, length: number, room: number) =>
    MARGIN + Math.max(0, (room - length * scale) / 2) - start * scale;
  return { scale, x: at(rect.x, rect.width, width), y: at(rect.y, rect.height, height) };
}

/** All of the board. */
export const fitView = (plan: Rect, notes: ReadonlyArray<Rect>, screen: Size): BoardView =>
  frame(union([plan, ...notes]), screen, MIN_SCALE);

/** What the board opens on: everything if that is readable, else the start of the plan. */
export function openingView(plan: Rect, notes: ReadonlyArray<Rect>, screen: Size): BoardView {
  const all = fitView(plan, notes, screen);
  return all.scale >= MIN_OPENING_SCALE ? all : frame(plan, screen, MIN_OPENING_SCALE);
}

/** Zooms so that what is under `at`, a point on screen, stays there. */
export function zoomAt(view: BoardView, factor: number, at: Point): BoardView {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const ratio = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
}

/** Nobody can pan so far that nothing is left on screen. */
export function keepInSight(
  view: BoardView,
  plan: Rect,
  notes: ReadonlyArray<Rect>,
  screen: Size,
): BoardView {
  const { x, y, width, height } = union([plan, ...notes]);
  const { scale } = view;
  return {
    scale,
    x: clamp(view.x, KEEP - (x + width) * scale, screen.width - KEEP - x * scale),
    y: clamp(view.y, KEEP - (y + height) * scale, screen.height - KEEP - y * scale),
  };
}

/** The smallest move that brings `rect`, in screen pixels, into view. */
export function moveIntoView(rect: Rect, screen: Size): Point {
  const move = (start: number, length: number, room: number) => {
    const end = room - length - MARGIN;
    return start < MARGIN || end < MARGIN ? MARGIN - start : Math.min(0, end - start);
  };
  return {
    x: move(rect.x, rect.width, screen.width),
    y: move(rect.y, rect.height, screen.height - TOOLBAR + MARGIN),
  };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Where a new note goes: the free place nearest the middle of what is on screen. */
export function freeSpot(visible: Rect, taken: ReadonlyArray<Rect>): Point {
  const note = noteRect({ x: 0, y: 0, text: "" });
  const middle = {
    x: Math.round(visible.x + (visible.width - note.width) / 2),
    y: Math.round(visible.y + (visible.height - note.height) / 2),
  };
  const step = 24;
  const gap = 12;
  let best: { readonly spot: Point; readonly distance: number } | null = null;
  for (let y = visible.y + gap; y + note.height + gap <= visible.y + visible.height; y += step)
    for (let x = visible.x + gap; x + note.width + gap <= visible.x + visible.width; x += step) {
      const distance = Math.hypot(x - middle.x, y - middle.y);
      if (best !== null && distance >= best.distance) continue;
      const roomy = {
        x: x - gap,
        y: y - gap,
        width: note.width + gap * 2,
        height: note.height + gap * 2,
      };
      if (taken.some((rect) => overlaps(roomy, rect))) continue;
      best = { spot: { x: Math.round(x), y: Math.round(y) }, distance };
    }
  return best?.spot ?? middle;
}
