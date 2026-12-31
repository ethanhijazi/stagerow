import { isWebPagePath } from "@t3tools/client-runtime/stagerow/outputs";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  isWorkspaceAudioPreviewPath,
  isWorkspacePreviewEntryPath,
  isWorkspaceVideoPreviewPath,
} from "@t3tools/shared/filePreview";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, PlayIcon } from "lucide-react";
import { useState } from "react";

import { useTheme } from "../../hooks/useTheme";
import { PierreEntryIcon } from "../chat/PierreEntryIcon";
import { AttachmentFilePreview } from "../files/AttachmentFilePreview";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";

const splitPath = (path: string) => {
  const cut = path.lastIndexOf("/");
  return { folder: path.slice(0, Math.max(0, cut)), name: path.slice(cut + 1) };
};

/** Files the team made. One that is there opens over the page; a web page opens in the Test view. */
export function OutputFiles({
  environmentId,
  workspaceRoot,
  paths,
  present,
  onOpenPage,
}: {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly paths: ReadonlyArray<string>;
  /** The paths that are files in the project now. */
  readonly present: ReadonlyArray<string>;
  readonly onOpenPage: (path: string) => void;
}) {
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const [opened, setOpened] = useState<string | null>(null);
  const there = new Set(present);
  const file = opened === null ? null : splitPath(opened);
  return (
    <>
      <ul className="-mx-2 flex flex-col">
        {paths.map((path) => {
          const { folder, name } = splitPath(path);
          const label = (
            <>
              <PierreEntryIcon pathValue={path} kind="file" theme={resolvedTheme} />
              <span dir="ltr" className="min-w-0 flex-1 text-start">
                <span className="block text-sm font-medium wrap-anywhere">{name}</span>
                {folder === "" ? null : (
                  <span className="block text-xs wrap-anywhere text-muted-foreground">
                    {folder}
                  </span>
                )}
              </span>
            </>
          );
          return (
            <li key={path}>
              {there.has(path) ? (
                <button
                  type="button"
                  className="group flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:py-2.5"
                  onClick={() => (isWebPagePath(path) ? onOpenPage(path) : setOpened(path))}
                >
                  {label}
                  {isWebPagePath(path) ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                      <PlayIcon aria-hidden className="size-3" />
                      <T context="opens a web page to try it">Try it</T>
                    </span>
                  ) : (
                    <ChevronRightIcon
                      aria-hidden
                      className="size-4 shrink-0 text-muted-foreground/60 group-hover:text-foreground"
                    />
                  )}
                </button>
              ) : (
                <div className="flex items-center gap-3 px-2 py-1.5 opacity-60">{label}</div>
              )}
            </li>
          );
        })}
      </ul>
      <Dialog open={opened !== null} onOpenChange={(open) => (open ? undefined : setOpened(null))}>
        <DialogPopup
          showCloseButton={false}
          className="h-[min(85dvh,56rem)] max-w-5xl overflow-hidden"
        >
          {opened === null || file === null ? null : (
            <>
              <DialogTitle className="sr-only" dir="ltr">
                {opened}
              </DialogTitle>
              <OpenedFile
                key={opened}
                environmentId={environmentId}
                workspaceRoot={workspaceRoot}
                path={opened}
                name={file.name}
                origin={file.folder || gt({ context: "where a file is" })`Project folder`}
                onClose={() => setOpened(null)}
              />
            </>
          )}
        </DialogPopup>
      </Dialog>
    </>
  );
}

function OpenedFile({
  environmentId,
  workspaceRoot,
  path,
  name,
  origin,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly path: string;
  readonly name: string;
  readonly origin: string;
  readonly onClose: () => void;
}) {
  // The server shows only known media in place. Anything else is fetched and read as text.
  const inline =
    isWorkspacePreviewEntryPath(path) ||
    isWorkspaceAudioPreviewPath(path) ||
    isWorkspaceVideoPreviewPath(path);
  const resource = {
    _tag: "draft-workspace-file" as const,
    cwd: workspaceRoot,
    path,
    ...(inline ? {} : { disposition: "attachment" as const }),
  };
  return (
    <AttachmentFilePreview
      name={name}
      mimeType="application/octet-stream"
      sizeBytes={0}
      asset={{ environmentId, resource }}
      origin={origin}
      onClose={onClose}
    />
  );
}
