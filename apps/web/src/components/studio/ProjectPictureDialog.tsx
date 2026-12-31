import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { STAGEROW_DIRECTORY } from "@t3tools/contracts/stagerow";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as Base64 from "effect/encoding/Base64";
import { T, useGT, useMessages, Var } from "gt-react";
import { ImageUpIcon, ShapesIcon, Undo2Icon } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";

import {
  checkProjectAccess,
  checkProjectConnection,
  type ProjectGroupUpdate,
  reportProjectFailure,
  useProjectGroupUpdate,
} from "../../hooks/useProjectGroupUpdate";
import { encodeCanvasOnThisThread, renderThumbnail } from "../../lib/imageCanvas";
import { refreshProjectFaviconUrl } from "../../state/assets";
import { useEnvironment } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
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
import { toastManager } from "../ui/toast";
import { hasProjectPicture, StudioProjectIcon } from "./StudioProjectIcon";

// Every Lucide icon loads with it.
const ProjectIconPickerDialog = lazy(() =>
  import("../settings/ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPickerDialog,
  })),
);

/** A square PNG, small enough to send over any connection. Null when the browser can't read it. */
async function squarePng(file: File): Promise<string | null> {
  const image = await renderThumbnail(file, encodeCanvasOnThisThread).catch(() => null);
  return image === null ? null : Base64.encode(new Uint8Array(await image.arrayBuffer()));
}

/** Sets the picture shown beside the project's name, from this device or as an icon. */
export function ProjectPictureDialog({
  project,
  onClose,
}: {
  readonly project: EnvironmentProject;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [pickingIcon, setPickingIcon] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  // An older server would save the picture's encoded text as if it were the file.
  const canUpload =
    useEnvironment(project.environmentId)?.serverConfig?.environment.capabilities
      .base64FileTransfer === true;
  const { updateProjectGroup } = useProjectGroupUpdate();
  const { environmentId, workspaceRoot } = project;
  const members = [{ environmentId, id: project.id, environmentLabel: null }];
  const failed = gt`Failed to update project icon`;

  const save = async (update: ProjectGroupUpdate) => {
    setSaving(true);
    const result = await updateProjectGroup(members, update, failed);
    if (result._tag === "Success" && update.faviconPath != null)
      refreshProjectFaviconUrl({
        environmentId,
        cwd: workspaceRoot,
        faviconPath: update.faviconPath,
      });
    setSaving(false);
  };

  const upload = async (file: File) => {
    if (
      checkProjectAccess(members, failed, m) !== null ||
      checkProjectConnection(members, failed, m) !== null
    )
      return;
    setSaving(true);
    const contents = await squarePng(file);
    if (contents === null) {
      setSaving(false);
      toastManager.add({
        type: "error",
        title: gt`That picture can't be opened`,
        description: gt`Try a PNG or JPEG instead.`,
      });
      return;
    }
    // Named by content: every device caches a picture by its path, so a new one needs a new path.
    const revision = fileContentRevision(contents).split(":")[1]!.slice(0, 12);
    const relativePath = `${STAGEROW_DIRECTORY}/icon-${revision}.png`;
    const written = await writeFile({
      environmentId,
      input: { cwd: workspaceRoot, relativePath, contents, encoding: "base64" },
    });
    if (written._tag === "Failure") {
      setSaving(false);
      reportProjectFailure(failed, written, m);
      return;
    }
    await save({ faviconPath: relativePath, projectIcon: null });
  };

  if (pickingIcon)
    return (
      <Suspense fallback={null}>
        <ProjectIconPickerDialog
          current={project.projectIcon ?? null}
          projectName={project.title}
          open
          onOpenChange={setPickingIcon}
          onSelect={(icon) => void save({ faviconPath: null, projectIcon: icon })}
        />
      </Suspense>
    );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            <T>Project picture</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Shown next to <Var>{project.title}</Var> in the sidebar.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex items-center gap-5">
            <StudioProjectIcon project={project} className="size-20" />
            <div className="flex min-w-0 flex-1 flex-col items-stretch gap-2">
              {canUpload ? (
                <Button
                  variant="outline"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageUpIcon />
                  {saving ? <T>Saving…</T> : <T>Upload picture</T>}
                </Button>
              ) : null}
              <Button variant="outline" disabled={saving} onClick={() => setPickingIcon(true)}>
                <ShapesIcon />
                <T>Choose icon</T>
              </Button>
              {hasProjectPicture(project) ? (
                <Button
                  variant="ghost-muted"
                  disabled={saving}
                  onClick={() => void save({ faviconPath: null, projectIcon: null })}
                >
                  <Undo2Icon />
                  <T>Use first letter</T>
                </Button>
              ) : null}
            </div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            // Naming types makes an iPhone hand over its HEIC photos as JPEG.
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            aria-label={gt`Upload picture`}
            className="hidden"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              // Choosing the same file again still counts as a change.
              event.currentTarget.value = "";
              if (file) void upload(file);
            }}
          />
        </DialogPanel>
        <DialogFooter>
          <Button onClick={onClose}>
            <T>Done</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
