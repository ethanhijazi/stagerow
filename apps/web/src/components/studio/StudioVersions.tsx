import type { StagerowController } from "@t3tools/client-runtime/stagerow/controller";
import {
  canStartVersion,
  currentVersion,
  renameVersion,
} from "@t3tools/client-runtime/stagerow/engine";
import type { StagerowBoard, StagerowVersion } from "@t3tools/contracts/stagerow";
import { T, useGT, useLocale } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { applyChange } from "./studios";

export function useVersionTitle() {
  const gt = useGT();
  return ({ name, number }: Pick<StagerowVersion, "name" | "number">) =>
    name ?? gt`Version ${{ number }}`;
}

export function useVersionDate() {
  const locale = useLocale();
  return (at: string) => new Date(at).toLocaleDateString(locale, { dateStyle: "medium" });
}

/** Which version is on screen, and the way to every other. */
export function VersionMenu({
  board,
  shown,
  controller,
  onShow,
  onStartNext,
}: {
  readonly board: StagerowBoard;
  readonly shown: StagerowVersion;
  readonly controller: StagerowController;
  readonly onShow: (number: number) => void;
  readonly onStartNext: () => void;
}) {
  const gt = useGT();
  const titleOf = useVersionTitle();
  const dateOf = useVersionDate();
  const [renaming, setRenaming] = useState(false);
  const next = currentVersion(board).number + 1;
  const startable = canStartVersion(board);
  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="sm"
              variant="outline"
              className="min-w-0 shrink"
              aria-label={gt`Version: ${{ name: titleOf(shown) }}`}
            />
          }
        >
          <span dir="auto" className="max-w-40 truncate">
            {titleOf(shown)}
          </span>
          <ChevronDownIcon />
        </MenuTrigger>
        <MenuPopup align="start" className="w-72">
          <MenuRadioGroup value={shown.number} onValueChange={(number: number) => onShow(number)}>
            {board.versions.toReversed().map((version) => (
              <MenuRadioItem key={version.number} value={version.number} closeOnClick>
                <span className="flex items-center gap-2 py-0.5">
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate">
                      {titleOf(version)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {version.name === null
                        ? ""
                        : `${gt`Version ${{ number: version.number }}`} · `}
                      {version.finishedAt === null ? (
                        board.run?.status === "completed" ? (
                          <T>Ready</T>
                        ) : (
                          <T>In progress</T>
                        )
                      ) : (
                        gt`Finished ${{ date: dateOf(version.finishedAt) }}`
                      )}
                    </span>
                  </span>
                  <MenuRadioItemIndicator>
                    <CheckIcon className="size-4" />
                  </MenuRadioItemIndicator>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuItem onClick={() => setRenaming(true)}>
            <PencilIcon />
            <span className="min-w-0 truncate">{gt`Rename ${{ name: titleOf(shown) }}`}</span>
          </MenuItem>
          <MenuItem disabled={!startable} onClick={onStartNext}>
            <PlusIcon />
            <span className="min-w-0">
              {gt`Start Version ${{ number: next }}`}
              {startable ? null : (
                <span className="block text-xs text-muted-foreground">
                  <T>When your team is done working</T>
                </span>
              )}
            </span>
          </MenuItem>
        </MenuPopup>
      </Menu>
      {renaming ? (
        <RenameVersionDialog
          version={shown}
          onClose={() => setRenaming(false)}
          onRename={(name) => applyChange(controller, renameVersion(shown.number, name))}
        />
      ) : null}
    </>
  );
}

function RenameVersionDialog({
  version,
  onRename,
  onClose,
}: {
  readonly version: StagerowVersion;
  readonly onRename: (name: string) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(version.name ?? "");
  const numbered = gt`Version ${{ number: version.number }}`;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-sm">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            onRename(name);
            onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Name ${{ version: numbered }}`}</DialogTitle>
            <DialogDescription>
              {gt`Leave it empty to call it ${{ version: numbered }}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Input
              autoFocus
              value={name}
              maxLength={60}
              placeholder={numbered}
              aria-label={gt`Version name`}
              onChange={(event) => setName(event.target.value)}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit">
              <T>Save</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

/** What now: the team is done, so try it or go on with the next version. */
export function VersionReady({
  version,
  testing,
  onTest,
  onStartNext,
}: {
  readonly version: StagerowVersion;
  /** The user is in Test already. */
  readonly testing: boolean;
  readonly onTest: () => void;
  readonly onStartNext: () => void;
}) {
  const gt = useGT();
  const title = useVersionTitle()(version);
  const next = version.number + 1;
  return (
    <section
      aria-label={title}
      className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 border-b bg-card px-4 py-3.5"
    >
      <CircleCheckIcon aria-hidden className="size-7 shrink-0 text-success max-md:hidden" />
      <div className="min-w-0 flex-1 basis-72">
        <h2 dir="auto" className="text-base font-bold tracking-tight">
          {gt`${{ version: title }} is ready`}
        </h2>
        <p className="max-w-[78ch] text-sm text-pretty text-muted-foreground">
          {testing
            ? gt`Want something changed or added? Start Version ${{ number: next }} and say what.`
            : gt`Your team finished every task. Try it out, and start Version ${{ number: next }} when you want something changed or added.`}
        </p>
      </div>
      <div className="flex items-center gap-2 max-md:w-full max-md:*:flex-1">
        <Button variant={testing ? "default" : "outline"} onClick={onStartNext}>
          <PlusIcon />
          {gt`Start Version ${{ number: next }}`}
        </Button>
        {testing ? null : (
          <Button onClick={onTest}>
            <PlayIcon />
            <T>Test it</T>
          </Button>
        )}
      </div>
    </section>
  );
}
