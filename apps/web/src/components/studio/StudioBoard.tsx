import { assignModel, isGated, setGate, taskRunOf } from "@t3tools/client-runtime/stagerow/engine";
import type { StagerowController } from "@t3tools/client-runtime/stagerow/controller";
import { addNote, editNote, removeNote } from "@t3tools/client-runtime/stagerow/notes";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type StagerowBoard,
  type StagerowNote,
  stagerowNotesPath,
  type StagerowPlan,
} from "@t3tools/contracts/stagerow";
import { T, useGT, Var } from "gt-react";
import { StickyNoteIcon } from "lucide-react";
import { useRef, useState } from "react";

import { cn, randomUUID } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { StickyNote } from "./StickyNote";
import { applyChange, useStudioNotes } from "./studios";
import { boardLayout, CARD_HEIGHT, CARD_WIDTH, departmentHues, relatedTasks } from "./studio.logic";
import { TaskCard } from "./TaskCard";
import { Whiteboard, type WhiteboardHandle } from "./Whiteboard";
import { freeSpot, noteRect, type Point } from "./whiteboard.logic";

/** The note's own controls, which show under it while it is written in. */
const NOTE_CONTROLS = { width: 272, height: 156 };

const NO_NOTES: ReadonlyArray<StagerowNote> = [];

/** The plan's tasks on a whiteboard, with the user's sticky notes around them. */
export function StudioBoard({
  id,
  version,
  plan,
  board,
  controller,
  pastNotes = NO_NOTES,
  environmentId,
  entries,
  openTaskId,
  dragging,
  onOpenTask,
}: {
  /** The project's, for the board to open where it was left. */
  readonly id: string;
  /** The version the plan is for. */
  readonly version: number;
  readonly plan: StagerowPlan;
  readonly board: StagerowBoard;
  /** Null for a finished version, which nothing can change. */
  readonly controller: StagerowController | null;
  /** The notes of a finished version. */
  readonly pastNotes?: ReadonlyArray<StagerowNote>;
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

  const gt = useGT();
  const whiteboard = useRef<WhiteboardHandle>(null);
  const live = useStudioNotes(controller);
  const notes = live?.notes ?? pastNotes;
  const [moving, setMoving] = useState<({ readonly noteId: string } & Point) | null>(null);
  /** The note being written in, and what it said before. */
  const [writing, setWriting] = useState<{ readonly noteId: string; readonly was: string } | null>(
    null,
  );
  const change = controller?.notes.change ?? (() => {});

  const write = (note: StagerowNote) => {
    setWriting({ noteId: note.id, was: note.text });
    whiteboard.current?.reveal(noteRect(note), NOTE_CONTROLS);
  };
  const add = (spot: Point) => {
    if (live?.phase !== "ready") return;
    const note: StagerowNote = {
      id: randomUUID(),
      x: Math.round(spot.x),
      y: Math.round(spot.y),
      text: "",
      color: "yellow",
      shared: false,
      createdAt: new Date().toISOString(),
    };
    change(addNote(note));
    write(note);
  };
  const addInView = () => {
    const visible = whiteboard.current?.visible();
    if (visible)
      add(
        freeSpot(visible, [
          ...layout.cards.map(({ x, y }) => ({ x, y, width: CARD_WIDTH, height: CARD_HEIGHT })),
          ...notes.map(noteRect),
        ]),
      );
  };
  const remove = (note: StagerowNote) => {
    setWriting(null);
    change(removeNote(note.id));
    if (note.text.trim() === "") return;
    const toast = toastManager.add({
      type: "success",
      title: gt`Note deleted`,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          change(addNote(note));
          toastManager.close(toast);
        },
      },
    });
  };
  /** A note left without text goes away, and can come back if it had some. */
  const close = (note: StagerowNote) => {
    const was = writing?.noteId === note.id ? writing.was : note.text;
    setWriting((current) => (current?.noteId === note.id ? null : current));
    if (note.text.trim() === "") remove({ ...note, text: was });
  };

  return (
    <Whiteboard
      key={`${id}:${version}`}
      ref={whiteboard}
      id={`${id}:${version}`}
      plan={{ x: 0, y: 0, width: layout.width, height: layout.height }}
      notes={notes.map(noteRect)}
      dragging={dragging}
      writing={writing !== null}
      onDoubleClick={(at) => add({ x: at.x - 24, y: at.y - 24 })}
      onDragItem={(noteId, by, done) => {
        const note = notes.find((candidate) => candidate.id === noteId);
        if (note === undefined || by === null || done) setMoving(null);
        if (note === undefined || by === null) return;
        const to = { x: Math.round(note.x + by.x), y: Math.round(note.y + by.y) };
        if (done) change(editNote(noteId, to));
        else setMoving({ noteId, ...to });
      }}
      tools={
        live === null ? null : (
          <>
            {live.phase === "unreadable" || live.error !== null ? (
              <p
                role="status"
                className="basis-full text-xs *:rounded-md *:border *:bg-popover *:px-2 *:py-1 *:text-warning-foreground"
              >
                <span className="inline-block">
                  {live.phase === "unreadable"
                    ? gt`Your notes can't be read. ${{ file: stagerowNotesPath(version) }} is damaged. Fix or delete it to use notes again.`
                    : gt`Your notes are not saved yet. Trying again…`}
                </span>
              </p>
            ) : null}
            <div className="rounded-lg border bg-popover p-1 shadow-md/10">
              <SharedTooltipTrigger
                side="top"
                label={<T>You can also double-click an empty spot</T>}
                render={
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={live.phase !== "ready"}
                    onClick={addInView}
                  />
                }
              >
                <StickyNoteIcon />
                <T>Add note</T>
              </SharedTooltipTrigger>
            </div>
          </>
        )
      }
    >
      <div className="relative" style={{ width: layout.width, height: layout.height }}>
        {layout.stages.map((stage, index) => (
          <p
            key={stage.x}
            className="absolute top-6 bg-background pe-2 text-xs text-muted-foreground"
            style={{ left: stage.x, maxWidth: CARD_WIDTH }}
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
        {layout.cards.map(({ task, x, y }) => (
          // A dimmed card is see-through, and the dots behind it would run through its text.
          <div
            key={task.id}
            aria-hidden
            className="absolute rounded-lg bg-background"
            style={{ left: x, top: y, width: CARD_WIDTH, height: CARD_HEIGHT }}
          />
        ))}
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
        {notes.map((note) => (
          <StickyNote
            key={note.id}
            note={note}
            at={moving?.noteId === note.id ? moving : note}
            raised={moving?.noteId === note.id}
            editing={writing?.noteId === note.id}
            onEdit={live === null ? null : () => write(note)}
            onClose={() => close(note)}
            onChange={(next) => change(editNote(note.id, next))}
            onMove={(by) => change(editNote(note.id, { x: note.x + by.x, y: note.y + by.y }))}
            onDelete={() => remove(note)}
          />
        ))}
      </div>
    </Whiteboard>
  );
}
