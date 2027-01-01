import {
  STAGEROW_NOTE_COLORS,
  STAGEROW_NOTE_MAX_LENGTH,
  type StagerowNote,
} from "@t3tools/contracts/stagerow";
import { T, useGT, useLocale } from "gt-react";
import { CheckIcon, EyeIcon, Trash2Icon } from "lucide-react";
import { useRef } from "react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { arrowOf } from "./Whiteboard";
import { NOTE_WIDTH, type Point } from "./whiteboard.logic";

type NoteColor = StagerowNote["color"];

/** Paper, so the text is dark in both themes. */
const PAPER: Record<NoteColor, string> = {
  yellow: "bg-[oklch(0.93_0.1_98)] dark:bg-[oklch(0.85_0.11_95)]",
  pink: "bg-[oklch(0.9_0.065_5)] dark:bg-[oklch(0.81_0.085_5)]",
  blue: "bg-[oklch(0.91_0.05_240)] dark:bg-[oklch(0.81_0.075_240)]",
  green: "bg-[oklch(0.92_0.08_145)] dark:bg-[oklch(0.83_0.095_150)]",
  purple: "bg-[oklch(0.9_0.055_300)] dark:bg-[oklch(0.8_0.08_300)]",
};

const TEXT = "block w-full px-3.5 pt-3 pb-1 text-sm leading-5 wrap-anywhere whitespace-pre-wrap";

/** Clicking one writes in it. Only then does it show what else can be done with it. */
export function StickyNote({
  note,
  at,
  raised,
  editing,
  onEdit,
  onClose,
  onChange,
  onMove,
  onDelete,
}: {
  readonly note: StagerowNote;
  /** Where it is now, which is ahead of the note while it is dragged. */
  readonly at: Point;
  readonly raised: boolean;
  readonly editing: boolean;
  /** Null on a finished version, where notes can only be read. */
  readonly onEdit: (() => void) | null;
  readonly onClose: () => void;
  readonly onChange: (change: Partial<Pick<StagerowNote, "text" | "color" | "shared">>) => void;
  readonly onMove: (by: Point) => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const root = useRef<HTMLElement>(null);
  const colorNames: Record<NoteColor, string> = {
    yellow: gt`Yellow`,
    pink: gt`Pink`,
    blue: gt`Blue`,
    green: gt`Green`,
    purple: gt`Purple`,
  };
  const closeFromKeyboard = () => {
    onClose();
    // The button takes the text field's place once this has rendered.
    requestAnimationFrame(() => root.current?.querySelector("button")?.focus());
  };
  return (
    <article
      ref={root}
      data-board-item={onEdit ? note.id : undefined}
      aria-label={gt`Sticky note`}
      style={{ left: at.x, top: at.y, width: NOTE_WIDTH }}
      className={cn("absolute", raised || editing ? "z-30" : "z-20")}
      onBlur={(event) => {
        if (!editing || event.currentTarget.contains(event.relatedTarget)) return;
        // Going to another window is not leaving the note.
        const { activeElement } = event.currentTarget.ownerDocument;
        if (!event.currentTarget.contains(activeElement)) onClose();
      }}
      onKeyDown={(event) => {
        if (!editing) return;
        const done = event.key === "Enter" && (event.metaKey || event.ctrlKey);
        if (event.key !== "Escape" && !done) return;
        event.preventDefault();
        closeFromKeyboard();
      }}
    >
      <div
        className={cn(
          "flex min-h-28 flex-col rounded-sm text-black shadow-md/20 transition-shadow duration-150 motion-reduce:transition-none",
          PAPER[note.color],
          raised && "shadow-xl/30",
          editing && "ring-2 ring-primary",
        )}
      >
        {editing ? (
          <textarea
            autoFocus
            data-board-still
            dir="auto"
            value={note.text}
            maxLength={STAGEROW_NOTE_MAX_LENGTH}
            aria-label={gt`Note text`}
            placeholder={gt`Write a note…`}
            onFocus={(event) => {
              const { length } = event.currentTarget.value;
              event.currentTarget.setSelectionRange(length, length);
            }}
            onChange={(event) => onChange({ text: event.target.value })}
            className={cn(
              TEXT,
              "min-h-18 flex-1 cursor-text resize-none field-sizing-content bg-transparent outline-none select-text placeholder:text-current placeholder:opacity-55 pointer-coarse:text-base pointer-coarse:leading-5",
            )}
          />
        ) : onEdit ? (
          <button
            type="button"
            onClick={onEdit}
            onKeyDown={(event) => {
              const arrow = arrowOf(event.key);
              const step = event.shiftKey ? 96 : 24;
              if (arrow) onMove({ x: arrow.x * step, y: arrow.y * step });
              else if (event.key === "Delete" || event.key === "Backspace") onDelete();
              else return;
              event.preventDefault();
            }}
            className={cn(
              TEXT,
              "flex min-h-18 flex-1 cursor-pointer flex-col justify-start rounded-t-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:text-base pointer-coarse:leading-5",
            )}
          >
            <span dir="auto" className="block">
              {note.text}
            </span>
          </button>
        ) : (
          <p dir="auto" className={cn(TEXT, "min-h-18 flex-1")}>
            {note.text}
          </p>
        )}
        <p className="flex flex-wrap items-center justify-between gap-x-2 px-3.5 pt-1 pb-2 text-2xs leading-4 opacity-70">
          <span>
            {new Date(note.createdAt).toLocaleDateString(locale, { dateStyle: "medium" })}
          </span>
          {note.shared ? (
            <span className="flex items-center gap-1 font-medium">
              <EyeIcon aria-hidden className="size-3" />
              <T context="a note the orchestrator can read">Orchestrator</T>
            </span>
          ) : null}
        </p>
      </div>
      {editing ? (
        // The same size at every zoom. A press on it leaves the caret in the text.
        <div
          data-board-still
          className="absolute top-full left-0 flex w-68 origin-top-left cursor-default flex-col gap-2.5 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg/10"
          style={{ transform: "scale(calc(1 / var(--board-scale))) translateY(8px)" }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <div className="flex items-center justify-between">
            <div role="group" aria-label={gt`Color`} className="flex gap-1.5">
              {STAGEROW_NOTE_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={colorNames[color]}
                  aria-pressed={note.color === color}
                  onClick={() => onChange({ color })}
                  className={cn(
                    "relative flex size-6 cursor-pointer items-center justify-center rounded-full border border-black/15 text-black outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:size-7 pointer-coarse:after:absolute pointer-coarse:after:-inset-1",
                    PAPER[color],
                  )}
                >
                  {note.color === color ? <CheckIcon aria-hidden className="size-3.5" /> : null}
                </button>
              ))}
            </div>
            <Button
              size="icon-sm"
              variant="ghost-destructive"
              aria-label={gt`Delete note`}
              title={gt`Delete note`}
              onClick={onDelete}
            >
              <Trash2Icon />
            </Button>
          </div>
          <div className="border-t pt-2.5">
            <label className="flex cursor-pointer items-center justify-between gap-3 font-medium">
              <T>Share with orchestrator</T>
              <Switch
                size="sm"
                checked={note.shared}
                onCheckedChange={(shared) => onChange({ shared })}
              />
            </label>
            <p className="mt-1 text-xs text-pretty text-muted-foreground">
              {note.shared ? (
                <T>The orchestrator reads this when it plans, in this version and later ones.</T>
              ) : (
                <T>
                  Only for you. It is saved in the project folder, where agents are told not to look
                  but could.
                </T>
              )}
            </p>
          </div>
        </div>
      ) : null}
    </article>
  );
}
