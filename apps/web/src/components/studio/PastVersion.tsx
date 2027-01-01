import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { StagerowController } from "@t3tools/client-runtime/stagerow/controller";
import { currentVersion, versionActivity } from "@t3tools/client-runtime/stagerow/engine";
import { parseNotes } from "@t3tools/client-runtime/stagerow/notes";
import { parseVersionRecord } from "@t3tools/client-runtime/stagerow/versions";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  type StagerowBoard,
  stagerowNotesPath,
  type StagerowSnapshotFiles,
  type StagerowVersion,
  stagerowVersionPath,
} from "@t3tools/contracts/stagerow";
import { T, useGT } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { pastFiles } from "./pastFiles";
import { RunPanel } from "./RunPanel";
import { StudioBoard } from "./StudioBoard";
import { StudioThread } from "./StudioThread";
import { studioKey } from "./studios";
import type { StudioView } from "./studioSearch";
import { useVersionDate, useVersionTitle } from "./StudioVersions";
import { TaskDrawer } from "./TaskDrawer";
import { TestNotice } from "./TestNotice";
import { TestPane } from "./TestPane";

/** A finished version as its team left it. Nothing in here changes it. */
export function PastVersion({
  project,
  environmentLabel,
  version,
  board,
  controller,
  entries,
  view,
  taskId,
  onOpenTask,
  page,
  onPage,
  onLeave,
  onTestNow,
}: {
  readonly project: EnvironmentProject;
  readonly environmentLabel: string;
  readonly version: StagerowVersion;
  /** The project's own board, on the version being worked on. */
  readonly board: StagerowBoard;
  readonly controller: StagerowController;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly view: StudioView;
  readonly taskId: string | undefined;
  readonly onOpenTask: (taskId: string | undefined) => void;
  /** The web page to show in Test, when one was asked for. */
  readonly page: string | undefined;
  /** Shows a web page in this version's Test. */
  readonly onPage: (path: string) => void;
  readonly onLeave: () => void;
  /** Opens Test on the project as it is now. */
  readonly onTestNow: (page?: string) => void;
}) {
  const gt = useGT();
  const titleOf = useVersionTitle();
  const dateOf = useVersionDate();
  const current = currentVersion(board);
  const { data, error, refresh } = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId: project.environmentId,
      input: {
        cwd: project.workspaceRoot,
        relativePath: stagerowVersionPath(version.number),
        allowMissing: true,
      },
    }),
  );
  const notes = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId: project.environmentId,
      input: {
        cwd: project.workspaceRoot,
        relativePath: stagerowNotesPath(version.number),
        allowMissing: true,
      },
    }),
  );
  const pastNotes = notes.data === null ? null : parseNotes(notes.data.contents);
  const record =
    data === null || data.exists === false ? null : (parseVersionRecord(data.contents) ?? null);
  const past = record && {
    ...record.board,
    // One left with tasks undone never ended its run, and its clock would still tick.
    run: record.board.run && {
      ...record.board.run,
      endedAt: record.board.run.endedAt ?? version.finishedAt,
    },
  };
  const openTask = past?.plan?.tasks.find((task) => task.id === taskId) ?? null;
  // Until the next version's team starts, the project's files are still this version's.
  const filesUntouched =
    version.number === current.number - 1 &&
    board.run === null &&
    versionActivity(board).length === 0;
  // After that they come from the copy kept in Git, made into a folder of its own when looked at.
  const wantsCopy = !filesUntouched && version.snapshot?.saved === true;
  const files = useEnvironmentQuery(
    wantsCopy && (view === "test" || openTask !== null)
      ? pastFiles({
          environmentId: project.environmentId,
          input: { projectId: project.id, version: version.number },
        })
      : null,
  );
  const copy = files.data?.opened === true ? files.data : null;
  const opening = wantsCopy && files.data === null && files.error === null;
  const testing = view === "test" && copy !== null;

  return (
    <>
      <section
        aria-label={titleOf(version)}
        className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 border-b bg-muted/50 px-4 py-3"
      >
        <ArchiveIcon aria-hidden className="size-5 shrink-0 text-muted-foreground max-md:hidden" />
        <div className="min-w-0 flex-1 basis-72">
          <h2 dir="auto" className="text-sm font-semibold">
            {testing
              ? gt`Testing the files of ${{ version: titleOf(version) }}`
              : gt`You are looking back at ${{ version: titleOf(version) }}`}
          </h2>
          <p className="max-w-[78ch] text-sm text-pretty text-muted-foreground">
            {version.finishedAt === null
              ? null
              : gt`Finished ${{ date: dateOf(version.finishedAt) }}.`}{" "}
            {testing ? (
              <>
                <T>
                  This is a copy of its files from when it finished, so nothing you do here changes
                  your project.
                </T>{" "}
                {copy.hasAppleApp ? (
                  <T>Its iPhone or Mac app can't be opened from a copy, only its other files.</T>
                ) : null}
              </>
            ) : (
              <>
                <T>It is kept as your team left it, so nothing here can be changed.</T>{" "}
                {/* Test says more about the files itself. */}
                {view === "test" && !filesUntouched ? null : <SnapshotNote version={version} />}
              </>
            )}
          </p>
        </div>
        {testing ? (
          <Button variant="ghost" className="max-md:hidden" onClick={() => onTestNow()}>
            <T>Test the project as it is now</T>
          </Button>
        ) : null}
        <Button variant="outline" className="max-md:w-full" onClick={onLeave}>
          {gt`Go to ${{ version: titleOf(current) }}`}
        </Button>
      </section>
      {past === null || past.plan === null ? (
        data === null && error === null ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">
            <T>Opening this version…</T>
          </p>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                <T>This version can't be opened</T>
              </EmptyTitle>
              <EmptyDescription>
                {error ?? (
                  <T>Its file is missing or damaged. The project itself is not affected.</T>
                )}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={refresh}>
                <T>Try again</T>
              </Button>
            </EmptyContent>
          </Empty>
        )
      ) : (
        <div className="relative flex min-h-0 flex-1 overflow-hidden max-md:flex-col">
          {view === "plan" && past.orchestrator !== null ? (
            <section className="flex min-h-0 w-[26rem] shrink-0 flex-col border-e max-md:h-1/2 max-md:w-full max-md:border-e-0 max-md:border-b">
              <h2 className="flex h-10 shrink-0 items-center border-b px-4 text-sm font-medium">
                <T>Orchestrator</T>
              </h2>
              <StudioThread
                threadRef={scopeThreadRef(project.environmentId, past.orchestrator.threadId)}
                closed
              />
            </section>
          ) : null}
          {view === "test" ? (
            filesUntouched || copy !== null ? (
              <TestPane
                project={project}
                environmentLabel={environmentLabel}
                state={{ board: past, manifest: record?.manifest ?? null }}
                controller={controller}
                copy={copy && { root: copy.root, reopen: files.refresh }}
                page={page}
                onPage={onPage}
              />
            ) : opening ? (
              <p role="status" className="p-6 text-sm text-muted-foreground">
                <T>Opening this version's files…</T>
              </p>
            ) : (
              <TestNotice
                title={gt`The files of ${{ version: titleOf(version) }} can't be opened`}
                body={
                  <>
                    {files.data?.opened === false ? (
                      <ClosedNote reason={files.data.reason} />
                    ) : wantsCopy ? (
                      files.error
                    ) : version.snapshot === null ? (
                      <T>No copy of its files was kept.</T>
                    ) : (
                      <SnapshotNote version={version} />
                    )}{" "}
                    <T>
                      You can still test the project as it is now, with the work of later versions
                      in it.
                    </T>
                  </>
                }
              >
                {wantsCopy ? (
                  <Button variant="outline" disabled={files.isPending} onClick={files.refresh}>
                    <T>Try again</T>
                  </Button>
                ) : null}
                <Button onClick={() => onTestNow(page)}>
                  <T>Test the project as it is now</T>
                </Button>
              </TestNotice>
            )
          ) : notes.data === null && notes.error === null ? (
            // The board opens on all there is, so it waits to know what that is.
            <div className="flex-1" />
          ) : (
            <StudioBoard
              id={studioKey(project)}
              version={version.number}
              plan={past.plan}
              board={past}
              controller={null}
              {...(pastNotes ? { pastNotes } : {})}
              environmentId={project.environmentId}
              entries={entries}
              openTaskId={openTask?.id ?? null}
              dragging={false}
              onOpenTask={(id) => onOpenTask(id === taskId ? undefined : id)}
            />
          )}
          {view === "run" && past.run !== null ? (
            <aside
              aria-label={gt`Run`}
              className="w-72 shrink-0 overflow-y-auto overscroll-contain border-s p-4 max-md:max-h-2/5 max-md:w-full max-md:border-s-0 max-md:border-t"
            >
              <RunPanel
                plan={past.plan}
                board={past}
                controller={null}
                environmentId={project.environmentId}
                onOpenTask={onOpenTask}
              />
            </aside>
          ) : null}
          {openTask && view !== "test" ? (
            <TaskDrawer
              key={openTask.id}
              task={openTask}
              state={{ board: past, manifest: record?.manifest ?? null }}
              controller={null}
              environmentId={project.environmentId}
              workspaceRoot={project.workspaceRoot}
              entries={entries}
              onClose={() => onOpenTask(undefined)}
              onOpenPage={filesUntouched || copy !== null ? onPage : onTestNow}
              filesRoot={opening ? null : (copy?.root ?? project.workspaceRoot)}
              filesNote={
                filesUntouched ? undefined : opening ? (
                  <T>Opening this version's files…</T>
                ) : copy !== null ? (
                  <T>Files open as they were when this version finished.</T>
                ) : (
                  <T>
                    Files open as they are in the project now, with the work of later versions in
                    them.
                  </T>
                )
              }
            />
          ) : null}
        </div>
      )}
    </>
  );
}

function ClosedNote({
  reason,
}: {
  readonly reason: Extract<StagerowSnapshotFiles, { opened: false }>["reason"];
}): ReactNode {
  switch (reason) {
    case "missing":
      return <T>The copy of its files is no longer in the project's Git data.</T>;
    case "too_large":
      return <T>The copy of its files is too large to open here.</T>;
    case "failed":
      return <T>The copy of its files could not be read.</T>;
  }
}

/** Whether the files were kept too, and why not. */
function SnapshotNote({ version: { snapshot } }: { readonly version: StagerowVersion }) {
  if (snapshot === null) return null;
  if (snapshot.saved) return <T>A copy of its files is kept in the project's Git data.</T>;
  switch (snapshot.reason) {
    case "no_git":
      return <T>Its files were not copied, because this project does not use Git.</T>;
    case "too_large":
      return <T>Its files were too large to copy.</T>;
    case "submodules":
      return <T>Its files were not copied, because the project holds other Git projects.</T>;
    case "failed":
      return <T>Its files could not be copied.</T>;
  }
}
