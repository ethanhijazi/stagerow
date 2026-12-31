import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  canCreateProjectInEnvironment,
  getAddProjectInitialQuery,
  getNewProjectPathPreview,
  projectPathWhitespaceMessage,
  resolveAddProjectPath,
} from "@t3tools/client-runtime/operations/projects";
import {
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
} from "@t3tools/client-runtime/state/filesystem";
import {
  appendBrowsePathSegment,
  findProjectByPath,
  hasTrailingPathSeparator,
  hasUnrepresentableProjectPathWhitespace,
  inferProjectTitleFromPath,
} from "@t3tools/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { resolvePastedPath } from "@t3tools/shared/path";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { CornerLeftUpIcon, FolderIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { useNewProject } from "../../hooks/useNewProject";
import { newProjectId } from "../../lib/utils";
import { useProjects, waitForProject } from "../../state/entities";
import {
  type EnvironmentPresentation,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { filesystemEnvironment, useFilesystemReadAccess } from "../../state/filesystem";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentsWithScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import { getEnvironmentBrowsePlatform } from "../CommandPalette.logic";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { rememberKnownStudio } from "../studio/knownStudios";
import { studioBriefs } from "../studio/studioBriefs";
import { studioKey } from "../studio/studios";
import { useOpenStudio } from "../studio/useOpenStudio";
import { setWalkthrough } from "../studio/walkthroughs";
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
import { Label } from "../ui/label";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  closeCreateProject,
  type ProjectIdea,
  useCreateProjectDialog,
} from "./createProjectDialogStore";
import { homeRelativePath } from "./start.logic";

const NAME_MAX_LENGTH = 200;
const FOLDERS_SHOWN = 100;

export function CreateProjectDialogHost() {
  const { session, idea } = useCreateProjectDialog();
  return session === null ? null : (
    <CreateProjectDialog key={session} session={session} idea={idea} />
  );
}

/** The connected computers this browser may add a project to, this one first. */
function useProjectComputers(): ReadonlyArray<EnvironmentPresentation> {
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const allowed = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const rank = (environment: EnvironmentPresentation) =>
    environment.environmentId === primaryEnvironmentId ? 0 : 1;
  return environments
    .filter(
      (environment) =>
        canCreateProjectInEnvironment(environment.connection.phase) &&
        environment.serverConfig !== null &&
        allowed.has(environment.environmentId),
    )
    .toSorted((left, right) => rank(left) - rank(right) || left.label.localeCompare(right.label));
}

function CreateProjectDialog({
  session,
  idea,
}: {
  readonly session: number;
  readonly idea: ProjectIdea | null;
}) {
  const computers = useProjectComputers();
  const [pickedId, setPickedId] = useState<EnvironmentId | null>(null);
  const [name, setName] = useState(idea?.name ?? "");
  const computer =
    computers.find((environment) => environment.environmentId === pickedId) ?? computers[0];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeCreateProject();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        {computer === undefined ? (
          <NoComputer />
        ) : (
          <CreateProjectForm
            // Folders belong to one computer.
            key={computer.environmentId}
            session={session}
            brief={idea?.brief ?? null}
            computer={computer}
            name={name}
            onName={setName}
            computerField={
              computers.length > 1 ? (
                <ComputerField
                  computers={computers}
                  value={computer.environmentId}
                  onChange={setPickedId}
                />
              ) : null
            }
          />
        )}
      </DialogPopup>
    </Dialog>
  );
}

function CreateProjectHeader() {
  return (
    <DialogHeader>
      <DialogTitle>
        <T>Create a project</T>
      </DialogTitle>
      <DialogDescription>
        <T>A project is a folder where your models work.</T>
      </DialogDescription>
    </DialogHeader>
  );
}

function NoComputer() {
  return (
    <>
      <CreateProjectHeader />
      <DialogPanel>
        <p className="text-sm">
          <T>
            No connected computer can take a new project. Check your connections, then try again.
          </T>
        </p>
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={closeCreateProject}>
          <T>Cancel</T>
        </Button>
        <Button render={<Link to="/settings/connections" onClick={closeCreateProject} />}>
          <T>Open connections</T>
        </Button>
      </DialogFooter>
    </>
  );
}

function ComputerField({
  computers,
  value,
  onChange,
}: {
  readonly computers: ReadonlyArray<EnvironmentPresentation>;
  readonly value: EnvironmentId;
  readonly onChange: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const label = (environment: EnvironmentPresentation) => (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <EnvironmentMachineIcon
        kind={resolveEnvironmentMachineKind(environment.serverConfig)}
        className="size-3.5 shrink-0"
      />
      <span className="truncate" dir={textDirection(environment.label)}>
        {environment.label}
      </span>
    </span>
  );
  const chosen = computers.find((environment) => environment.environmentId === value);
  return (
    <div className="flex flex-col gap-2">
      <Label render={<span />}>
        <T>Computer</T>
      </Label>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
        items={computers.map((environment) => ({
          value: environment.environmentId,
          label: environment.label,
        }))}
      >
        <SelectTrigger aria-label={gt`Computer`}>
          <SelectValue>{chosen ? label(chosen) : null}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {computers.map((environment) => (
            <SelectItem key={environment.environmentId} value={environment.environmentId}>
              {label(environment)}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

function CreateProjectForm({
  session,
  brief,
  computer,
  name,
  onName,
  computerField,
}: {
  readonly session: number;
  /** The example's brief, which waits in the plan step of a new project. */
  readonly brief: string | null;
  readonly computer: EnvironmentPresentation;
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly computerField: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const nameId = useId();
  const { environmentId, serverConfig } = computer;
  const newProjectsRoot = serverConfig?.newProjectsRoot ?? null;
  const [folder, setFolder] = useState<"new" | "existing">(
    newProjectsRoot === null ? "existing" : "new",
  );
  const startingPath = getAddProjectInitialQuery(serverConfig?.settings.addProjectBaseDirectory);
  const [path, setPath] = useState(startingPath);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projects = useProjects();
  const existing = useExistingFolder({
    environmentId,
    path,
    platform: getEnvironmentBrowsePlatform(serverConfig?.environment.platform.os),
    enabled: folder === "existing",
  });
  const createNewProject = useNewProject();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const updateProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });
  const openStudio = useOpenStudio();

  const title = name.trim();
  // The folder the listing starts in is usually home, which nobody means to hand over whole.
  const existingPath = path === startingPath ? null : existing.folderPath;
  const known =
    existingPath === null
      ? undefined
      : findProjectByPath(
          projects.filter((project) => project.environmentId === environmentId),
          existingPath,
        );
  const ready = folder === "new" ? title.length > 0 : existingPath !== null;

  const openWalkthrough = async (projectRef: ScopedProjectRef) => {
    const key = studioKey({ environmentId, id: projectRef.projectId });
    rememberKnownStudio(key);
    if (brief !== null && known === undefined) studioBriefs.set(key, brief);
    setWalkthrough(key, true);
    // Closed while the project was being made: it is there, but the user went elsewhere.
    if (useCreateProjectDialog.getState().session !== session) return;
    closeCreateProject();
    await openStudio(projectRef);
  };

  const openFolder = async (workspaceRoot: string): Promise<string | null> => {
    const projectId = known?.id ?? newProjectId();
    const result =
      known === undefined
        ? await createProject({
            environmentId,
            input: {
              projectId,
              title: title || inferProjectTitleFromPath(workspaceRoot),
              workspaceRoot,
              createWorkspaceRootIfMissing: false,
              defaultModelSelection: null,
            },
          })
        : known.archivedAt != null
          ? await updateProject({ environmentId, input: { projectId, archived: false } })
          : null;
    if (result?._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return null;
      return thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`;
    }
    const projectRef = { environmentId, projectId };
    const appeared = await waitForProject(projectRef).then(
      () => null,
      (cause: unknown) => thrownErrorMessage(cause, m) ?? gt`Failed to open project`,
    );
    if (appeared !== null) return appeared;
    await openWalkthrough(projectRef);
    return null;
  };

  const submit = async () => {
    if (!ready || submitting) return;
    setSubmitting(true);
    setError(null);
    if (folder === "new")
      await createNewProject({ environmentId, name: title, publishTo: null }, openWalkthrough);
    else if (existingPath !== null) setError(await openFolder(existingPath));
    setSubmitting(false);
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <CreateProjectHeader />
      <DialogPanel>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor={nameId}>
              <T context="field label, the name of a project">Name</T>
            </Label>
            <Input
              id={nameId}
              autoFocus
              autoComplete="off"
              maxLength={NAME_MAX_LENGTH}
              disabled={submitting || known !== undefined}
              value={known?.title ?? name}
              onChange={(event) => onName(event.currentTarget.value)}
            />
            {brief === null || known !== undefined ? null : (
              <p className="text-xs text-muted-foreground">
                <T>Next, you can read and change what the team will build.</T>
              </p>
            )}
          </div>
          {computerField}
          <div className="flex flex-col gap-2">
            <Label render={<span />}>
              <T>Folder</T>
            </Label>
            <RadioGroup
              aria-label={gt`Folder`}
              disabled={submitting}
              value={folder}
              onValueChange={(next) => {
                setFolder(next === "existing" ? "existing" : "new");
                setError(null);
              }}
            >
              <FolderChoice value="new" disabled={newProjectsRoot === null}>
                <T>Make a new folder</T>
                {newProjectsRoot === null ? (
                  <T>Update Stagerow on this computer to use this.</T>
                ) : (
                  <span dir="ltr" className="font-mono wrap-anywhere">
                    {homeRelativePath(getNewProjectPathPreview(newProjectsRoot, title))}
                  </span>
                )}
              </FolderChoice>
              <FolderChoice value="existing">
                <T>Use a folder I already have</T>
                <T>Pick a folder with work in it. Nothing in it changes yet.</T>
              </FolderChoice>
            </RadioGroup>
            {folder === "existing" ? (
              <FolderPicker
                listing={existing}
                path={path}
                disabled={submitting}
                onPath={(next) => {
                  setPath(next);
                  setError(null);
                }}
              />
            ) : null}
            {known === undefined || folder === "new" ? null : (
              <p role="status" className="text-sm text-muted-foreground">
                <T>This folder is already a project, so that project opens.</T>
              </p>
            )}
          </div>
          {error === null ? null : (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost-muted" onClick={closeCreateProject}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={!ready || submitting}>
          {submitting ? <T>Creating…</T> : <T>Create and start planning</T>}
        </Button>
      </DialogFooter>
    </form>
  );
}

function FolderChoice({
  value,
  disabled = false,
  children: [title, detail],
}: {
  readonly value: "new" | "existing";
  readonly disabled?: boolean;
  readonly children: readonly [ReactNode, ReactNode];
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 has-data-checked:border-primary has-data-checked:bg-primary/12 has-data-disabled:cursor-default">
      <Radio className="mt-0.5" value={value} disabled={disabled} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

/** Lists the folders of the computer the project goes on, which may not be this one. */
function useExistingFolder({
  environmentId,
  path,
  platform,
  enabled,
}: {
  readonly environmentId: EnvironmentId;
  readonly path: string;
  readonly platform: string;
  readonly enabled: boolean;
}) {
  const m = useMessages();
  const access = useFilesystemReadAccess(environmentId);
  const browse = getFilesystemBrowsePath(path, platform, enabled && access.canReadFiles);
  const listing = useEnvironmentQuery(
    browse.isBrowsing && browse.directoryPath.length > 0
      ? filesystemEnvironment.browse({
          environmentId,
          input: { partialPath: browse.directoryPath },
        })
      : null,
  );
  const { visibleEntries, exactEntry } = filterFilesystemBrowseEntries(
    listing.data?.entries ?? [],
    browse.filterQuery,
  );
  const loading = browse.isBrowsing && listing.isPending && listing.data === null;
  // The listing knows the full path behind `~`, which is how a project already there is found.
  const listed = !browse.isBrowsing
    ? null
    : hasTrailingPathSeparator(path)
      ? (listing.data?.parentPath ?? null)
      : (exactEntry?.fullPath ?? null);
  const resolved = resolveAddProjectPath({ rawPath: listed ?? path, platform }, m);
  const unusable =
    listed !== null && hasUnrepresentableProjectPathWhitespace(listed, platform)
      ? m(projectPathWhitespaceMessage)
      : resolved.ok || path.trim().length === 0
        ? null
        : resolved.error;
  return {
    canBrowse: access.canReadFiles,
    loading,
    entries: visibleEntries,
    problem: unusable ?? listing.error ?? null,
    folderPath: unusable === null && !loading && resolved.ok ? resolved.path : null,
    parentPath: browse.canBrowseUp ? browse.parentPath : null,
    enter: (folderName: string) => appendBrowsePathSegment(browse.directoryPath, folderName),
  };
}

function FolderPicker({
  listing,
  path,
  disabled,
  onPath,
}: {
  readonly listing: ReturnType<typeof useExistingFolder>;
  readonly path: string;
  readonly disabled: boolean;
  readonly onPath: (path: string) => void;
}) {
  const gt = useGT();
  const { parentPath, entries } = listing;
  const rowClassName =
    "flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default pointer-coarse:min-h-11";
  return (
    <div className="flex flex-col gap-2">
      <Input
        aria-label={gt`Folder path`}
        font="mono"
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={path}
        onChange={(event) => onPath(resolvePastedPath(path, event.currentTarget.value))}
      />
      {listing.canBrowse ? (
        <div className="h-44 overflow-y-auto rounded-lg border p-1">
          {parentPath === null ? null : (
            <button
              type="button"
              className={rowClassName}
              disabled={disabled}
              onClick={() => onPath(parentPath)}
            >
              <CornerLeftUpIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <T>Up one folder</T>
            </button>
          )}
          {entries.slice(0, FOLDERS_SHOWN).map((entry) => (
            <button
              key={entry.fullPath}
              type="button"
              className={rowClassName}
              disabled={disabled}
              onClick={() => onPath(listing.enter(entry.name))}
            >
              <FolderIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate" dir={textDirection(entry.name)}>
                {entry.name}
              </span>
            </button>
          ))}
          {listing.loading ? (
            <p role="status" className="px-2 py-1.5 text-sm text-muted-foreground">
              <T>Loading folders…</T>
            </p>
          ) : entries.length > FOLDERS_SHOWN ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              <T>There are more folders. Keep typing to narrow the list.</T>
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>This connection cannot browse folders. Enter an absolute path.</T>
        </p>
      )}
      {listing.problem === null ? null : (
        <p role="alert" className="text-sm text-muted-foreground">
          {listing.problem}
        </p>
      )}
    </div>
  );
}
