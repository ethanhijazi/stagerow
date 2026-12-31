import { useDroppable } from "@dnd-kit/core";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  assignmentOf,
  canAssign,
  canSetGate,
  isGated,
  taskRunOf,
  taskStatus,
} from "@t3tools/client-runtime/stagerow/engine";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { T, useGT, useMessages } from "gt-react";
import { LockIcon, LockOpenIcon, PlusIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { useQuietThreadShell } from "../../state/entities";
import { Button } from "../ui/button";
import { Menu, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { CARD_HEIGHT, CARD_WIDTH, describeSelection, type PlacedTask } from "./studio.logic";
import { StudioModelIcon, StudioModelMenu } from "./StudioModelMenu";
import { TaskClock, taskStatusStyle } from "./taskStatus";

/** Whether a running agent has stopped to ask the user something. */
export function useNeedsAnswer(environmentId: EnvironmentId, board: StagerowBoard, taskId: string) {
  const run = taskRunOf(board, taskId);
  const shell = useQuietThreadShell(
    run?.state === "running" ? scopeThreadRef(environmentId, run.threadId) : null,
  );
  return shell !== null && (shell.hasPendingApprovals || shell.hasPendingUserInput);
}

export function TaskCard({
  placed: { task, x, y },
  board,
  environmentId,
  entries,
  hue,
  selected,
  dimmed,
  dragging,
  readOnly,
  onOpen,
  onHover,
  onAssign,
  onGate,
}: {
  readonly placed: PlacedTask;
  readonly board: StagerowBoard;
  readonly environmentId: EnvironmentId;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly hue: number;
  readonly selected: boolean;
  readonly dimmed: boolean;
  /** A model is being dragged somewhere over the studio. */
  readonly dragging: boolean;
  /** The card is part of a finished version. */
  readonly readOnly: boolean;
  readonly onOpen: () => void;
  readonly onHover: (hovered: boolean) => void;
  readonly onAssign: (selection: ModelSelection | null) => void;
  readonly onGate: (gated: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const status = taskStatus(board, task);
  const run = taskRunOf(board, task.id);
  const assignment = assignmentOf(board, task.id);
  const assignable = !readOnly && canAssign(board, task.id);
  const gated = isGated(board, task);
  const needsAnswer = useNeedsAnswer(environmentId, board, task.id);
  const { setNodeRef, isOver } = useDroppable({ id: task.id, disabled: !assignable });
  const { icon: StatusIcon, label, className: statusClassName } = taskStatusStyle(status, readOnly);
  const assigned = assignment && describeSelection(entries, assignment);
  const running = status === "running";
  const GateIcon = gated ? LockIcon : LockOpenIcon;

  return (
    <article
      ref={setNodeRef}
      data-task={task.id}
      data-status={status}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      style={
        {
          left: x,
          top: y,
          width: CARD_WIDTH,
          height: CARD_HEIGHT,
          "--department": `oklch(var(--department-lightness) 0.12 ${hue})`,
        } as CSSProperties
      }
      className={cn(
        "absolute flex flex-col rounded-lg border bg-card transition-[opacity,box-shadow,border-color] duration-150 [--department-lightness:0.52] motion-reduce:transition-none dark:[--department-lightness:0.76]",
        selected && "border-(--department) ring-1 ring-(--department)",
        status === "failed" && !selected && "border-destructive/60",
        dimmed && "opacity-40",
        dragging && !assignable && "opacity-40",
        isOver && "border-primary ring-2 ring-primary",
      )}
    >
      <div
        className={cn(
          "flex h-7 shrink-0 items-center gap-2 rounded-t-md px-3 text-xs font-medium",
          running
            ? "bg-(--department) text-white dark:text-black"
            : "bg-(--department)/16 text-(--department)",
        )}
      >
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {task.department}
        </span>
        {run ? (
          <span className="tabular-nums">
            <TaskClock startedAt={run.startedAt} endedAt={run.endedAt} />
          </span>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-3 pt-2 pb-2">
        <h3 className="text-sm leading-snug font-medium">
          <button
            type="button"
            onClick={onOpen}
            onFocus={() => onHover(true)}
            onBlur={() => onHover(false)}
            className="line-clamp-2 cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
          >
            <span dir="auto">{task.title}</span>
          </button>
        </h3>
        <p
          className={cn(
            "mt-1 flex items-center gap-1.5 text-xs",
            needsAnswer ? "text-warning-foreground" : statusClassName,
          )}
        >
          <StatusIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{needsAnswer ? gt`Needs your answer` : m(label)}</span>
        </p>
        <div className="relative z-10 mt-auto min-w-0 pe-3">
          {readOnly ? (
            assigned ? (
              <p className="flex h-6 items-center gap-1.5 text-xs">
                {assigned.entry ? <StudioModelIcon entry={assigned.entry} /> : null}
                <span className="truncate">{assigned.name}</span>
              </p>
            ) : null
          ) : (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    variant={assigned ? "ghost" : "outline"}
                    size="xs"
                    disabled={!assignable}
                    aria-label={
                      assigned
                        ? gt`Model for ${task.title}: ${assigned.name}`
                        : gt`Choose a model for ${task.title}`
                    }
                    className={cn("max-w-full", assigned && "-ms-1.5")}
                  />
                }
              >
                {assigned ? (
                  <>
                    {assigned.entry ? <StudioModelIcon entry={assigned.entry} /> : null}
                    <span className="truncate">{assigned.name}</span>
                    {assigned.entry ? null : (
                      <span className="text-warning-foreground">
                        <T>Not connected</T>
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <PlusIcon />
                    {dragging ? <T>Drop here</T> : <T>Add a model</T>}
                  </>
                )}
              </MenuTrigger>
              <StudioModelMenu
                entries={entries}
                onPick={onAssign}
                onClear={assignment ? () => onAssign(null) : undefined}
              />
            </Menu>
          )}
        </div>
      </div>
      {/* On the edge the dependency lines leave from: the gate holds back what follows. */}
      <SharedTooltipTrigger
        side="top"
        label={
          gated ? (
            <T>Approval gate on. What follows waits for your sign-off.</T>
          ) : (
            <T>Add an approval gate</T>
          )
        }
        render={
          <button
            type="button"
            aria-pressed={gated}
            aria-label={gt`Approval gate after ${task.title}`}
            disabled={readOnly || !canSetGate(board, task.id)}
            onClick={() => onGate(!gated)}
            className={cn(
              "absolute top-1/2 -right-3 z-10 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border bg-card outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default pointer-coarse:after:absolute pointer-coarse:after:size-11",
              gated
                ? status === "done"
                  ? "border-success text-success-foreground"
                  : "border-warning bg-warning text-black"
                : "text-muted-foreground not-disabled:hover:border-foreground/40 not-disabled:hover:text-foreground disabled:opacity-0",
            )}
          />
        }
      >
        <GateIcon aria-hidden className="size-3" />
      </SharedTooltipTrigger>
    </article>
  );
}
