import { useDndContext } from "@dnd-kit/core";
import { useGT, T } from "gt-react";
import { MaximizeIcon, MinusIcon, PlusIcon } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  type BoardView,
  fitView,
  keepInSight,
  MAX_SCALE,
  MIN_SCALE,
  moveIntoView,
  openingView,
  type Point,
  type Rect,
  type Size,
  zoomAt,
} from "./whiteboard.logic";

/** `open` and `fit` follow the window and the board; `free` is where the user put it. */
type Place =
  | { readonly mode: "open" | "fit" }
  | { readonly mode: "free"; readonly view: BoardView };

/** Where each board was left, until the page closes. */
const places = new Map<string, Place>();

export interface WhiteboardHandle {
  /** What is on screen now, in the board's own coordinates. */
  readonly visible: () => Rect;
  /**
   * Brings a part of the board on screen, large enough to type in, with room for `controls` under
   * it, which are the same size at every zoom.
   */
  readonly reveal: (rect: Rect, controls: Size) => void;
}

interface Gesture {
  kind: "press" | "pan" | "item" | "pinch";
  readonly item: string | null;
  readonly start: Point;
  readonly pointers: Map<number, Point>;
}

const GRID = 24;
const ZOOM_STEP = 1.25;
const EDGE = 56;
/** Below this a note is too small to write in. */
const MIN_WRITING_SCALE = 0.75;

const middleOf = (points: ReadonlyArray<Point>): Point => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
});

/**
 * A surface to pan and zoom, by wheel, trackpad, drag, pinch, keyboard and buttons. A child marked
 * `data-board-item` can be dragged on it; one marked `data-board-still` keeps its presses.
 */
export function Whiteboard({
  ref,
  id,
  plan,
  notes,
  dragging,
  writing,
  tools,
  onDragItem,
  onDoubleClick,
  children,
}: {
  readonly ref: Ref<WhiteboardHandle>;
  /** Names the board to remember its place by. */
  readonly id: string;
  readonly plan: Rect;
  readonly notes: ReadonlyArray<Rect>;
  /** Something from outside is being dragged over the board, which then moves at its edges. */
  readonly dragging: boolean;
  /** The user is typing on the board, so on a phone the tools make room for it. */
  readonly writing: boolean;
  readonly tools: ReactNode;
  /** How far an item is from where its drag began. Null when a drag turned out to be a pinch. */
  readonly onDragItem: (id: string, by: Point | null, done: boolean) => void;
  readonly onDoubleClick: (at: Point) => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const surface = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Size | null>(null);
  const [place, setPlace] = useState<Place>(() => places.get(id) ?? { mode: "open" });
  /** Buttons move the board smoothly. Fingers and wheels are smooth already. */
  const [glide, setGlide] = useState(false);
  const [grabbing, setGrabbing] = useState(false);
  // Several wheel and pointer events can land before a render, and each builds on the last.
  const latest = useRef(place);
  const gesture = useRef<Gesture | null>(null);
  const dragged = useRef(false);

  const viewOf = (current: Place): BoardView =>
    current.mode === "free"
      ? current.view
      : screen === null
        ? { x: 0, y: 0, scale: 1 }
        : (current.mode === "fit" ? fitView : openingView)(plan, notes, screen);
  const view = viewOf(place);

  const go = (next: Place, smoothly: boolean) => {
    latest.current = next;
    places.set(id, next);
    setGlide(smoothly);
    setPlace(next);
  };
  const move = (change: (view: BoardView) => BoardView, smoothly = false) => {
    if (screen === null) return;
    const next = keepInSight(change(viewOf(latest.current)), plan, notes, screen);
    go({ mode: "free", view: next }, smoothly);
  };
  const panBy = (by: Point) =>
    move((current) => ({ ...current, x: current.x + by.x, y: current.y + by.y }));
  const zoomBy = (factor: number) => {
    if (screen === null) return;
    move((current) => zoomAt(current, factor, { x: screen.width / 2, y: screen.height / 2 }), true);
  };
  const onScreen = (event: { readonly clientX: number; readonly clientY: number }): Point => {
    const rect = surface.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the board before paint and follows its size, which only the browser knows
  useLayoutEffect(() => {
    const node = surface.current;
    if (node === null) return;
    const measure = () => setScreen({ width: node.clientWidth, height: node.clientHeight });
    measure();
    return observeResize(node, measure);
  }, []);

  const onWheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    if (event.ctrlKey || event.metaKey) {
      const delta = Math.max(-25, Math.min(25, event.deltaY * unit));
      const at = onScreen(event);
      move((current) => zoomAt(current, Math.exp(-delta / 100), at));
      return;
    }
    const sideways = event.shiftKey && event.deltaX === 0;
    panBy({
      x: -(sideways ? event.deltaY : event.deltaX) * unit,
      y: sideways ? 0 : -event.deltaY * unit,
    });
  });
  const gestureScale = useRef(1);
  const onSafariPinch = useEffectEvent((event: Event) => {
    event.preventDefault();
    // Fingers on a touch screen are pointers as well, which already zoom.
    if (gesture.current !== null) return;
    const { scale, clientX, clientY } = event as Event & {
      readonly scale: number;
      readonly clientX: number;
      readonly clientY: number;
    };
    if (!(scale > 0)) return;
    if (event.type === "gesturechange") {
      const factor = scale / gestureScale.current;
      const at = onScreen({ clientX, clientY });
      move((current) => zoomAt(current, factor, at));
    }
    gestureScale.current = scale;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- React wheel listeners are passive and React has no gesture events, so only native listeners can stop them from zooming the page
  useEffect(() => {
    const node = surface.current;
    if (node === null) return;
    const wheel = (event: WheelEvent) => onWheel(event);
    const pinch = (event: Event) => onSafariPinch(event);
    node.addEventListener("wheel", wheel, { passive: false });
    node.addEventListener("gesturestart", pinch, { passive: false });
    node.addEventListener("gesturechange", pinch, { passive: false });
    return () => {
      node.removeEventListener("wheel", wheel);
      node.removeEventListener("gesturestart", pinch);
      node.removeEventListener("gesturechange", pinch);
    };
  }, []);

  /**
   * Moves the board while a dragged thing is held near an edge that part of the plan is behind.
   * `entered` is false until it has been further in, so just coming in moves nothing.
   */
  const followEdge = useEffectEvent((pointer: Point, entered: boolean) => {
    if (screen === null) return "outside";
    const at = onScreen({ clientX: pointer.x, clientY: pointer.y });
    if (at.x < 0 || at.y < 0 || at.x > screen.width || at.y > screen.height) return "outside";
    const { x, y, scale } = viewOf(latest.current);
    const push = (value: number, room: number, start: number, end: number) =>
      value < EDGE && start < 0
        ? Math.min(-start, (EDGE - value) / 6)
        : value > room - EDGE && end > room
          ? Math.max(room - end, (room - EDGE - value) / 6)
          : 0;
    const by = {
      x: push(at.x, screen.width, x, x + plan.width * scale),
      y: push(at.y, screen.height, y, y + plan.height * scale),
    };
    if (by.x === 0 && by.y === 0) {
      const inside =
        Math.min(at.x, screen.width - at.x) > EDGE && Math.min(at.y, screen.height - at.y) > EDGE;
      return inside ? "inside" : "edge";
    }
    if (!entered) return "edge";
    panBy(by);
    return "moved";
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows a drag that began outside the board, so its pointer is the window's to report
  useEffect(() => {
    const view = surface.current?.ownerDocument.defaultView;
    if (!dragging || !view) return;
    let pointer: Point | null = null;
    let entered = false;
    let frame = 0;
    const step = () => {
      frame = 0;
      if (pointer === null) return;
      const result = followEdge(pointer, entered);
      if (result === "inside") entered = true;
      if (result === "moved") frame = view.requestAnimationFrame(step);
    };
    const onMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
      if (frame === 0) frame = view.requestAnimationFrame(step);
    };
    view.addEventListener("pointermove", onMove);
    return () => {
      view.removeEventListener("pointermove", onMove);
      view.cancelAnimationFrame(frame);
    };
  }, [dragging]);

  useImperativeHandle(ref, () => ({
    visible: () => {
      const { x, y, scale } = viewOf(latest.current);
      return {
        x: -x / scale,
        y: -y / scale,
        width: (screen?.width ?? 0) / scale,
        height: (screen?.height ?? 0) / scale,
      };
    },
    reveal: (rect, controls) => {
      if (screen === null) return;
      move((current) => {
        const shown =
          current.scale >= MIN_WRITING_SCALE
            ? current
            : zoomAt(current, 1 / current.scale, {
                x: current.x + (rect.x + rect.width / 2) * current.scale,
                y: current.y + (rect.y + rect.height / 2) * current.scale,
              });
        const by = moveIntoView(
          {
            x: shown.x + rect.x * shown.scale,
            y: shown.y + rect.y * shown.scale,
            width: Math.max(rect.width * shown.scale, controls.width),
            height: rect.height * shown.scale + controls.height,
          },
          screen,
        );
        return { ...shown, x: shown.x + by.x, y: shown.y + by.y };
      }, true);
    },
  }));

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Menus are drawn elsewhere, but React sends their events here too.
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
    if (event.target.closest("[data-board-still]")) return;
    const mouse = event.pointerType === "mouse";
    if (mouse && event.button !== 0 && event.button !== 1) return;
    // A mouse press opens a menu before anyone knows whether it is a drag.
    if (mouse && event.button === 0 && event.target.closest("[aria-haspopup]")) return;
    const point = { x: event.clientX, y: event.clientY };
    const current = gesture.current;
    if (current === null || mouse) {
      dragged.current = false;
      gesture.current = {
        kind: "press",
        item:
          event.button === 1
            ? null
            : (event.target.closest<HTMLElement>("[data-board-item]")?.dataset.boardItem ?? null),
        start: point,
        pointers: new Map([[event.pointerId, point]]),
      };
      return;
    }
    current.pointers.set(event.pointerId, point);
    if (current.kind === "item" && current.item !== null) onDragItem(current.item, null, true);
    current.kind = "pinch";
    dragged.current = true;
    for (const pointer of current.pointers.keys()) capture(event.currentTarget, pointer);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    const before = current?.pointers.get(event.pointerId);
    if (!current || !before) return;
    // Released outside the window.
    if (event.pointerType === "mouse" && event.buttons === 0) return endPointer(event);
    const point = { x: event.clientX, y: event.clientY };
    const { start } = current;
    if (current.kind === "press") {
      const slack = event.pointerType === "mouse" ? 4 : 8;
      if (Math.hypot(point.x - start.x, point.y - start.y) < slack) return;
      current.kind = current.item === null ? "pan" : "item";
      dragged.current = true;
      setGrabbing(true);
      capture(event.currentTarget, event.pointerId);
    }
    const points = [...current.pointers.values()];
    current.pointers.set(event.pointerId, point);
    if (current.kind === "item" && current.item !== null) {
      const { scale } = viewOf(latest.current);
      onDragItem(
        current.item,
        { x: (point.x - start.x) / scale, y: (point.y - start.y) / scale },
        false,
      );
    } else if (current.kind === "pinch") {
      const next = [...current.pointers.values()];
      const spread = ([a, b]: ReadonlyArray<Point>) =>
        a && b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
      const from = middleOf(points);
      const to = middleOf(next);
      const at = onScreen({ clientX: from.x, clientY: from.y });
      move((shown) => {
        const zoomed = zoomAt(shown, spread(next) / spread(points), at);
        return { ...zoomed, x: zoomed.x + to.x - from.x, y: zoomed.y + to.y - from.y };
      });
    } else panBy({ x: point.x - before.x, y: point.y - before.y });
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current?.pointers.has(event.pointerId)) return;
    if (current.kind === "item" && current.item !== null) {
      const { scale } = viewOf(latest.current);
      const by = { x: event.clientX - current.start.x, y: event.clientY - current.start.y };
      const cancelled = event.type === "pointercancel";
      onDragItem(current.item, cancelled ? null : { x: by.x / scale, y: by.y / scale }, true);
    }
    current.pointers.delete(event.pointerId);
    if (current.pointers.size > 0) {
      // The finger that stays goes on moving the board.
      current.kind = "pan";
      return;
    }
    gesture.current = null;
    setGrabbing(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey)
      return;
    const arrow = arrowOf(event.key);
    if (arrow) panBy({ x: arrow.x * -64, y: arrow.y * -64 });
    else if (event.key === "+" || event.key === "=") zoomBy(ZOOM_STEP);
    else if (event.key === "-") zoomBy(1 / ZOOM_STEP);
    else if (event.key === "0") go({ mode: "fit" }, true);
    else return;
    event.preventDefault();
  };

  /** Tabbing to a card off screen brings it on. The surface never scrolls, so nothing else would. */
  const onFocus = (target: Element) => {
    if (screen === null || target === surface.current || target.closest("[data-board-still]"))
      return;
    if (!surface.current?.contains(target) || !target.matches(":focus-visible")) return;
    const { left, top, width, height } = (
      target.closest("[data-task], [data-board-item]") ?? target
    ).getBoundingClientRect();
    const by = moveIntoView(
      { ...onScreen({ clientX: left, clientY: top }), width, height },
      screen,
    );
    if (by.x !== 0 || by.y !== 0)
      move((current) => ({ ...current, x: current.x + by.x, y: current.y + by.y }), true);
  };

  const dots = GRID * view.scale * (view.scale < 0.5 ? 2 : 1);
  const percent = Math.round(view.scale * 100);
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div
        ref={surface}
        role="group"
        tabIndex={0}
        aria-label={gt`Whiteboard. Arrow keys move it, plus and minus zoom, and 0 fits it to the screen.`}
        className={cn(
          "relative isolate min-w-0 flex-1 touch-none overflow-clip overscroll-contain outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          grabbing ? "cursor-grabbing **:cursor-grabbing!" : "cursor-grab",
          glide &&
            "transition-[background-position,background-size] duration-200 ease-out motion-reduce:transition-none",
        )}
        style={{
          backgroundImage:
            "radial-gradient(circle, color-mix(in oklab, var(--foreground) 16%, transparent) 1px, transparent 1.5px)",
          backgroundSize: `${dots}px ${dots}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onMouseDown={(event) => {
          // Or the browser starts its own scrolling.
          if (event.button === 1) event.preventDefault();
        }}
        onClickCapture={(event) => {
          // The end of a drag is no click. One from the keyboard has no detail.
          if (!dragged.current || event.detail === 0) return;
          dragged.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
        onDoubleClick={(event) => {
          const { target } = event;
          if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
          if (target.closest("[data-task], [data-board-item], [data-board-still]")) return;
          const at = onScreen(event);
          onDoubleClick({ x: (at.x - view.x) / view.scale, y: (at.y - view.y) / view.scale });
        }}
        onKeyDown={onKeyDown}
        onFocus={(event) => onFocus(event.target)}
      >
        <div
          className={cn(
            "absolute top-0 left-0 origin-top-left",
            glide && "transition-transform duration-200 ease-out motion-reduce:transition-none",
            screen === null && "invisible",
          )}
          style={
            {
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
              "--board-scale": view.scale,
            } as CSSProperties
          }
        >
          {children}
          {dragging ? <MeasurePlaces key={`${view.x}:${view.y}:${view.scale}`} /> : null}
        </div>
      </div>
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-2 p-3 *:pointer-events-auto",
          writing && "max-md:hidden",
        )}
      >
        {tools}
        <div
          role="group"
          aria-label={gt`Zoom`}
          className="flex items-center gap-0.5 rounded-lg border bg-popover p-1 shadow-md/10"
        >
          <SharedTooltipTrigger
            side="top"
            label={<T>Zoom out</T>}
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Zoom out`}
                disabled={view.scale <= MIN_SCALE}
                onClick={() => zoomBy(1 / ZOOM_STEP)}
              />
            }
          >
            <MinusIcon />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            side="top"
            label={<T>Back to full size</T>}
            render={
              <Button
                size="sm"
                variant="ghost"
                aria-label={gt`Zoom: ${{ percent }}%. Back to full size`}
                onClick={() => zoomBy(1 / view.scale)}
              />
            }
          >
            <span className="w-9 text-center tabular-nums">{percent}%</span>
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            side="top"
            label={<T>Zoom in</T>}
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Zoom in`}
                disabled={view.scale >= MAX_SCALE}
                onClick={() => zoomBy(ZOOM_STEP)}
              />
            }
          >
            <PlusIcon />
          </SharedTooltipTrigger>
          <span aria-hidden className="mx-1 h-4 w-px bg-border" />
          <Button
            size="sm"
            variant="ghost"
            aria-label={gt`Fit to screen`}
            onClick={() => go({ mode: "fit" }, true)}
          >
            <MaximizeIcon />
            <span className="max-md:hidden">
              <T>Fit to screen</T>
            </span>
            <span aria-hidden className="md:hidden">
              <T context="button, shows the whole board">Fit</T>
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The board can move under a dragged thing, so each move measures the places to drop it again. */
function MeasurePlaces() {
  const { measureDroppableContainers } = useDndContext();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the drag library reads places from the page, once it is drawn
  useEffect(() => measureDroppableContainers([]), [measureDroppableContainers]);
  return null;
}

function capture(node: Element, pointerId: number) {
  try {
    node.setPointerCapture(pointerId);
  } catch {
    // The finger left between the event and now.
  }
}

/** The direction of an arrow key. */
export function arrowOf(key: string): Point | null {
  switch (key) {
    case "ArrowLeft":
      return { x: -1, y: 0 };
    case "ArrowRight":
      return { x: 1, y: 0 };
    case "ArrowUp":
      return { x: 0, y: -1 };
    case "ArrowDown":
      return { x: 0, y: 1 };
    default:
      return null;
  }
}
