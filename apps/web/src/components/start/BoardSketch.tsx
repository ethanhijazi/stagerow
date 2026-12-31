import { taskStatus, type StagerowTaskStatus } from "@t3tools/client-runtime/stagerow/engine";
import type { StagerowBoard, StagerowPlan } from "@t3tools/contracts/stagerow";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { boardLayout, CARD_HEIGHT, CARD_WIDTH, departmentHues } from "../studio/studio.logic";

/** The paper boards are drawn on. */
export const DOT_GRID_CLASS =
  "bg-[radial-gradient(circle,color-mix(in_srgb,var(--foreground)_14%,transparent)_1px,transparent_1px)] bg-size-[18px_18px]";

const STATUS_FILL: Record<StagerowTaskStatus, string> = {
  queued: "fill-transparent stroke-foreground/30",
  waiting: "fill-transparent stroke-foreground/30",
  running: "fill-info stroke-info",
  awaiting_approval: "fill-warning stroke-warning",
  done: "fill-success stroke-success",
  failed: "fill-destructive stroke-destructive",
};

/** Largest a card is drawn, so a plan of one task does not fill the picture. */
const MAX_SCALE = 0.72;
const MAX_SMALL_SCALE = 0.32;

/** The project's own plan in small, with each task's state. The text beside it says the same. */
export function BoardSketch({
  plan,
  board,
  small = false,
}: {
  readonly plan: StagerowPlan;
  readonly board: StagerowBoard;
  /** Too small for the names of tasks. */
  readonly small?: boolean;
}) {
  const layout = boardLayout(plan);
  const hues = departmentHues(plan);
  const statuses = new Map(plan.tasks.map((task) => [task.id, taskStatus(board, task)]));
  // The layout leaves room for stage labels above the cards, which are not drawn here.
  const top = Math.min(...layout.cards.map((card) => card.y)) - 4;
  const bottom = Math.max(...layout.cards.map((card) => card.y)) + CARD_HEIGHT + 4;
  const left = 20;
  const width = layout.width - left * 2;
  const scale = small ? MAX_SMALL_SCALE : MAX_SCALE;
  return (
    <svg
      aria-hidden
      className="relative top-1/2 mx-auto size-full -translate-y-1/2"
      style={{ maxWidth: width * scale, maxHeight: (bottom - top) * scale }}
      viewBox={`${left} ${top} ${width} ${bottom - top}`}
      fill="none"
    >
      {layout.links.map(({ from, to, path }) => (
        <path
          key={`${from}:${to}`}
          d={path}
          strokeWidth={small ? 4 : 2.5}
          className={statuses.get(from) === "done" ? "stroke-success" : "stroke-foreground/25"}
        />
      ))}
      {layout.cards.map(({ task, x, y }) => {
        const status = statuses.get(task.id) ?? "queued";
        return (
          <g
            key={task.id}
            transform={`translate(${x} ${y})`}
            style={
              {
                "--department": `oklch(var(--department-lightness) 0.12 ${hues.get(task.department.toLowerCase()) ?? 0})`,
              } as CSSProperties
            }
            className="[--department-lightness:0.52] dark:[--department-lightness:0.76]"
          >
            <rect
              width={CARD_WIDTH}
              height={CARD_HEIGHT}
              rx={14}
              strokeWidth={small ? 4 : 2}
              className="fill-card stroke-foreground/15"
            />
            <path
              d={`M0 38V14A14 14 0 0 1 14 0H${CARD_WIDTH - 14}A14 14 0 0 1 ${CARD_WIDTH} 14V38Z`}
              className={small ? "fill-(--department)/45" : "fill-(--department)/22"}
            />
            <circle
              cx={CARD_WIDTH - (small ? 36 : 22)}
              cy={small ? 92 : 19}
              r={small ? 18 : 8}
              strokeWidth={small ? 6 : 3}
              className={STATUS_FILL[status]}
            />
            {small ? null : (
              <foreignObject x={14} y={48} width={CARD_WIDTH - 28} height={80}>
                <p
                  dir="auto"
                  className="line-clamp-3 text-xl leading-6.5 font-medium text-foreground wrap-anywhere"
                >
                  {task.title}
                </p>
              </foreignObject>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Where the plan will go: the same shapes, dashed. */
export function UnplannedSketch({ children }: { readonly children?: ReactNode }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-4 text-xs text-muted-foreground">
      <svg
        aria-hidden
        viewBox="0 0 306 108"
        fill="none"
        strokeWidth={1.5}
        strokeDasharray="5 4"
        className={cn("min-h-0 w-full stroke-foreground/25", children ? "max-w-77" : "max-w-40")}
      >
        <path d="M82 54C97 54 97 24 112 24M82 54C97 54 97 84 112 84M194 24C209 24 209 54 224 54M194 84C209 84 209 54 224 54" />
        <rect x={2} y={32} width={80} height={44} rx={6} />
        <rect x={112} y={2} width={82} height={44} rx={6} />
        <rect x={112} y={62} width={82} height={44} rx={6} />
        <rect x={224} y={32} width={80} height={44} rx={6} />
      </svg>
      {children}
    </div>
  );
}
