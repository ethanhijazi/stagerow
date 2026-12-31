import { assignModel, isGated, setGate, taskRunOf } from "@t3tools/client-runtime/stagerow/engine";
import type { StagerowController } from "@t3tools/client-runtime/stagerow/controller";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { StagerowBoard, StagerowPlan } from "@t3tools/contracts/stagerow";
import { T, Var } from "gt-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { applyChange } from "./studios";
import { boardLayout, CARD_WIDTH, departmentHues, relatedTasks } from "./studio.logic";
import { TaskCard } from "./TaskCard";

export function StudioBoard({
  plan,
  board,
  controller,
  environmentId,
  entries,
  openTaskId,
  dragging,
  onOpenTask,
}: {
  readonly plan: StagerowPlan;
  readonly board: StagerowBoard;
  /** Null for a finished version, which nothing can change. */
  readonly controller: StagerowController | null;
  readonly environmentId: EnvironmentId;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly openTaskId: string | null;
  readonly dragging: boolean;
  readonly onOpenTask: (taskId: string) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const layout = boardLayout(plan);
  const hues = departmentHues(plan);
  const related = hovered === null || dragging ? null : relatedTasks(plan, hovered);
  const gatedIds = new Set(plan.tasks.filter((task) => isGated(board, task)).map(({ id }) => id));

  return (
    <div className="min-h-0 min-w-0 flex-1 scrollbar-gutter-both overflow-auto overscroll-contain">
      <div
        className="relative m-auto min-h-full"
        style={{ width: layout.width, height: layout.height }}
      >
        {layout.stages.map((stage, index) => (
          <p
            key={stage.x}
            className="absolute top-6 text-xs text-muted-foreground"
            style={{ left: stage.x, width: CARD_WIDTH }}
          >
            <T>
              Stage <Var>{index + 1}</Var>
            </T>
          </p>
        ))}
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0"
          width={layout.width}
          height={layout.height}
          fill="none"
        >
          {layout.links.map(({ from, to, path }) => {
            const open = taskRunOf(board, from)?.state === "done";
            const lit = related === null ? false : related.has(from) && related.has(to);
            return (
              <path
                key={`${from}:${to}`}
                d={path}
                strokeWidth={lit ? 2 : 1.5}
                strokeDasharray={gatedIds.has(from) && !open ? "5 4" : undefined}
                className={cn(
                  "transition-[stroke] duration-150 motion-reduce:transition-none",
                  lit
                    ? "stroke-foreground/80"
                    : related !== null
                      ? "stroke-foreground/10"
                      : open
                        ? "stroke-success"
                        : "stroke-foreground/25",
                )}
              />
            );
          })}
        </svg>
        {layout.cards.map((placed) => (
          <TaskCard
            key={placed.task.id}
            placed={placed}
            board={board}
            environmentId={environmentId}
            entries={entries}
            hue={hues.get(placed.task.department.toLowerCase()) ?? 0}
            selected={openTaskId === placed.task.id}
            dimmed={related !== null && !related.has(placed.task.id)}
            dragging={dragging}
            readOnly={controller === null}
            onOpen={() => onOpenTask(placed.task.id)}
            onHover={(on) =>
              setHovered((current) =>
                on ? placed.task.id : current === placed.task.id ? null : current,
              )
            }
            onAssign={(selection) => {
              if (controller) applyChange(controller, assignModel([placed.task.id], selection));
            }}
            onGate={(gated) => {
              if (controller) applyChange(controller, setGate(placed.task.id, gated));
            }}
          />
        ))}
      </div>
    </div>
  );
}
