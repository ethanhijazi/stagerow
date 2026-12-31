import { useDraggable } from "@dnd-kit/core";
import type { StagerowController } from "@t3tools/client-runtime/stagerow/controller";
import {
  assignmentOf,
  assignModel,
  unassignedTasks,
} from "@t3tools/client-runtime/stagerow/engine";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { GripVerticalIcon, ListPlusIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { applyChange } from "./studios";
import { sameModel } from "./studio.logic";
import { StudioModelIcon } from "./StudioModelMenu";

const FILTER_FROM = 12;

export function ModelDock({
  entries,
  board,
  controller,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly board: StagerowBoard;
  readonly controller: StagerowController;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [filter, setFilter] = useState("");
  const open = unassignedTasks(board).map((task) => task.id);
  const count = entries.reduce((sum, entry) => sum + entry.models.length, 0);
  const query = filter.trim().toLowerCase();
  const groups = entries.flatMap((entry) => {
    const models =
      query === "" || entry.displayName.toLowerCase().includes(query)
        ? entry.models
        : entry.models.filter((model) => model.name.toLowerCase().includes(query));
    return models.length === 0 ? [] : [{ entry, models }];
  });

  return (
    <section aria-label={gt`Models`} className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium">
          <T>Models</T>
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          <span className="max-md:hidden">
            <T>Drag one onto a task.</T>
          </span>
          <span className="md:hidden">
            <T>Tap Add a model on a task.</T>
          </span>
        </p>
      </div>
      {count >= FILTER_FROM ? (
        <Input
          type="search"
          size="compact"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder={gt`Filter models`}
          aria-label={gt`Filter models`}
        />
      ) : null}
      {entries.length === 0 ? (
        <div className="flex flex-col items-start gap-2 text-xs text-muted-foreground">
          <T>No models are connected yet.</T>
          <Button
            size="xs"
            variant="outline"
            onClick={() => void navigate({ to: "/settings/providers" })}
          >
            <T>Connect a provider</T>
          </Button>
        </div>
      ) : null}
      {groups.map(({ entry, models }) => (
        <div key={entry.instanceId}>
          <h3 className="mb-1 truncate text-xs text-muted-foreground">{entry.displayName}</h3>
          <ul className="flex flex-col">
            {models.map((model) => {
              const selection = { instanceId: entry.instanceId, model: model.slug };
              return (
                <DockModel
                  key={model.slug}
                  entry={entry}
                  model={model}
                  selection={selection}
                  used={
                    board.plan?.tasks.filter((task) =>
                      sameModel(assignmentOf(board, task.id), selection),
                    ).length ?? 0
                  }
                  onAssignOpen={
                    open.length === 0
                      ? null
                      : () => applyChange(controller, assignModel(open, selection))
                  }
                />
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function DockModel({
  entry,
  model,
  selection,
  used,
  onAssignOpen,
}: {
  readonly entry: ProviderInstanceEntry;
  readonly model: ServerProviderModel;
  readonly selection: ModelSelection;
  readonly used: number;
  readonly onAssignOpen: (() => void) | null;
}) {
  const gt = useGT();
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `${selection.instanceId}:${selection.model}`,
    data: { selection },
  });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      data-model={model.slug}
      className={cn(
        "group/model -mx-2 flex h-8 cursor-grab touch-none items-center gap-2 rounded-md px-2 text-sm select-none hover:bg-accent active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
    >
      <StudioModelIcon entry={entry} />
      <span className="min-w-0 flex-1 truncate">{model.name}</span>
      {used > 0 ? (
        <span
          className="text-xs text-muted-foreground tabular-nums"
          aria-label={gt`Tasks with this model: ${used}`}
        >
          {used}
        </span>
      ) : null}
      {onAssignOpen === null ? null : (
        <span className="opacity-0 group-hover/model:opacity-100 has-focus-visible:opacity-100 pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            side="left"
            label={<T>Give to every task without a model</T>}
            render={
              <Button
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Give ${model.name} to every task without a model`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={onAssignOpen}
              />
            }
          >
            <ListPlusIcon />
          </SharedTooltipTrigger>
        </span>
      )}
      <GripVerticalIcon
        aria-hidden
        className="size-3.5 text-muted-foreground opacity-0 group-hover/model:opacity-100 pointer-coarse:hidden"
      />
    </li>
  );
}

/** What follows the pointer. */
export function DraggedModel({
  entries,
  selection,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly selection: ModelSelection;
}) {
  const entry = entries.find((candidate) => candidate.instanceId === selection.instanceId);
  const model = entry?.models.find((candidate) => candidate.slug === selection.model);
  return (
    <div className="flex h-8 w-max cursor-grabbing items-center gap-2 rounded-md border border-primary bg-popover px-3 text-sm font-medium shadow-lg">
      {entry ? <StudioModelIcon entry={entry} /> : null}
      {model?.name ?? selection.model}
    </div>
  );
}
