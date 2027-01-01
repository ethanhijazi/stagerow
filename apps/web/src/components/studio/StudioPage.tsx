import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  assignModel,
  canStartVersion,
  closeRun,
  currentVersion,
  isRunOpen,
  isTaskActive,
  setPaused,
  setRuntimeMode,
  unassignedTasks,
} from "@t3tools/client-runtime/stagerow/engine";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { projectHasReadyProvider } from "@t3tools/client-runtime/state/new-thread-project";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { STAGEROW_BOARD_PATH } from "@t3tools/contracts/stagerow";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { PauseIcon, PlayIcon, SquareIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { isElectron } from "../../env";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { isProviderInstancePickerReady, providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import {
  useEnvironment,
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
} from "../../state/environments";
import { openCreateProject } from "../start/createProjectDialogStore";
import { runtimeModeOptions, resolveRuntimeModeOption } from "../chat/runtimeModeConfig";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { usePortalContainer } from "../ui/portal-container";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset, useSidebar } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { DraggedModel, ModelDock } from "./ModelDock";
import { PastVersion } from "./PastVersion";
import { PlanBrief, PlanChat } from "./PlanPane";
import { RunPanel } from "./RunPanel";
import { guideStep } from "./studio.logic";
import { StudioBoard } from "./StudioBoard";
import { StudioGuide, StudioGuideFooter, type StudioGuideProps } from "./StudioGuide";
import type { StudioSearch, StudioView } from "./studioSearch";
import { useVersionTitle, VersionMenu, VersionReady } from "./StudioVersions";
import { applyChange, shownStudioProject, studioFor, studioKey, useStudioState } from "./studios";
import { TaskDrawer } from "./TaskDrawer";
import { TestPane } from "./TestPane";
import { UsagePanel } from "./UsagePanel";
import { useOpenStudio } from "./useOpenStudio";
import { setWalkthrough, useWalkthrough } from "./walkthroughs";

export function StudioPage() {
  const gt = useGT();
  const search = useSearch({ from: "/_chat/studio" });
  const openStudio = useOpenStudio();
  const projects = useProjects().filter((project) => project.isScratch !== true);
  const { environments } = useEnvironments();
  const { hideWhileShown } = useSidebar();
  const cramped = useMediaQuery("max-lg");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hides the app sidebar while a small window needs its room for the board
  useEffect(() => (cramped ? hideWhileShown() : undefined), [cramped, hideWhileShown]);
  const project = shownStudioProject(projects, search);
  const many = environments.length > 1;

  const picker = project ? (
    <Select
      value={studioKey(project)}
      onValueChange={(key) => {
        const next = projects.find((candidate) => studioKey(candidate) === key);
        if (next === undefined) return;
        void openStudio({ environmentId: next.environmentId, projectId: next.id });
      }}
    >
      <SelectTrigger size="sm" className="w-auto max-w-56" aria-label={gt`Project`}>
        <SelectValue>{project.title}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {projects.map((candidate) => (
          <SelectItem key={studioKey(candidate)} value={studioKey(candidate)}>
            {candidate.title}
            {many ? (
              <span className="ms-2 text-muted-foreground">
                {
                  environments.find(
                    (environment) => environment.environmentId === candidate.environmentId,
                  )?.label
                }
              </span>
            ) : null}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  ) : null;

  return (
    <SidebarInset
      {...workspaceAreaProps("studio", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {project ? (
        <Studio
          key={`${studioKey(project)}:${project.workspaceRoot}`}
          project={project}
          picker={picker}
          search={search}
        />
      ) : (
        <>
          <StudioHeader />
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                <T>Open a project to start</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>Agents work in a project folder. Pick the one your team should build in.</T>
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={openCreateProject}>
                <T>Create project</T>
              </Button>
            </EmptyContent>
          </Empty>
        </>
      )}
    </SidebarInset>
  );
}

function StudioHeader({ children }: { readonly children?: React.ReactNode }) {
  const gt = useGT();
  return (
    <WorkspacePageHeader electron={isElectron} className="border-b">
      <WorkspaceBreadcrumb ariaLabel={gt`Studio breadcrumb`}>
        <WorkspaceBreadcrumbItem current>
          <h1 className="truncate">
            <T context="the page where agents are planned and run">Studio</T>
          </h1>
        </WorkspaceBreadcrumbItem>
      </WorkspaceBreadcrumb>
      {children}
    </WorkspacePageHeader>
  );
}

function Studio({
  project,
  picker,
  search,
}: {
  readonly project: EnvironmentProject;
  readonly picker: React.ReactNode;
  readonly search: StudioSearch;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const portalContainer = usePortalContainer();
  const [controller] = useState(() => studioFor(project));
  const state = useStudioState(controller);
  const guided = useWalkthrough(studioKey(project));
  const titleOf = useVersionTitle();
  /** A new brief: for this version's plan, or for the version after it. */
  const [composing, setComposing] = useState<"plan" | "version" | null>(null);
  const [dragged, setDragged] = useState<ModelSelection | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const environment = useEnvironment(project.environmentId);
  const connection = environment?.connection.phase;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rereads the board when the server connects, which this component does not cause
  useEffect(() => {
    if (connection === "connected") void controller.refresh();
  }, [connection, controller]);
  const config = environment?.serverConfig ?? null;
  const providers = useEnvironmentProvidersIgnoringCheckedAt().get(project.environmentId);
  const entries =
    config === null || providers === undefined
      ? []
      : providerInstanceEntriesFor(providers, config.settings, project.id)
          .filter(isProviderInstancePickerReady)
          .map((entry) => ({
            ...entry,
            models: entry.models.filter((model) => model.isLegacy !== true),
          }));
  const noAgent =
    projectHasReadyProvider(
      connection === "connected",
      config === null || providers === undefined ? undefined : { ...config, providers },
      project.id,
    ) === false;
  const { board } = state;
  const { run } = board;
  const version = currentVersion(board);
  // Another window may start the next version, or run this one again, while the user writes.
  const startable = canStartVersion(board);
  const leaving = composing === "version" && startable;
  const plan = leaving ? null : board.plan;
  const finished = run?.status === "completed";
  const past = board.versions.find(
    ({ number, finishedAt }) => number === search.version && finishedAt !== null,
  );
  // The walkthrough shows a fresh plan before it asks for models.
  const view =
    plan === null ? "plan" : (search.view ?? (run !== null ? "run" : guided ? "plan" : "staff"));
  const openTask = plan?.tasks.find((task) => task.id === search.task) ?? null;
  const missing = unassignedTasks(board).length;
  const busy = run !== null && Object.values(run.tasks).some(isTaskActive);
  const go = (next: Pick<StudioSearch, "view" | "task" | "page" | "version">) =>
    void navigate({
      to: "/studio",
      search: { env: project.environmentId, project: project.id, ...next },
      replace: true,
    });
  const openTaskById = (taskId: string) =>
    go({ view, task: taskId === search.task ? undefined : taskId });
  const start = async () => {
    try {
      await controller.start();
      go({ view: "run" });
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not start the run`,
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };
  /** Tries the project as it is now, from a look back at a version it has moved on from. */
  const testNow = (page: string | undefined) => {
    setComposing(null);
    // Until the version being worked on has a plan, the files are still the last one's.
    const last = board.plan === null ? board.versions.at(-2)?.number : undefined;
    go({ view: "test", page, version: last });
  };
  const startNext = () => {
    setComposing("version");
    if (past) go({});
  };
  const planning = board.orchestrator === null || composing === "plan" || leaving;
  const planningVersion = leaving ? version.number + 1 : version.number;
  const step = guideStep({ view, board, briefing: planning, version: planningVersion, noAgent });
  const guide: StudioGuideProps = {
    step,
    view,
    missing,
    versionTitle: titleOf(version),
    nextVersion: finished ? version.number + 1 : null,
    onBack: () => {
      if (view === "test") go({ view: "run" });
      else if (view === "run") go({ view: "staff" });
      else if (view === "staff") go({ view: "plan" });
      else if (leaving) setComposing(null);
      else if (planning) void navigate({ to: "/" });
      else setComposing(finished ? "version" : "plan");
    },
    onNext:
      step === "connect"
        ? () =>
            void navigate({
              to: "/welcome",
              search: { back: true },
              hash: `agents:${project.environmentId}`,
            })
        : step === "staff"
          ? () => go({ view: "run" })
          : step === "ready" || step === "unstaffed"
            ? () => void start()
            : step === "done"
              ? () => go({ view: "test" })
              : step === "test"
                ? finished
                  ? startNext
                  : null
                : view === "plan" && plan !== null
                  ? () => {
                      setComposing(null);
                      go({ view: "staff" });
                    }
                  : null,
  };
  const closeTask = () => {
    const card = document.querySelector<HTMLElement>(`[data-task="${openTask?.id}"] h3 button`);
    go({ view });
    card?.focus({ preventScroll: true });
  };
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    // Menus and the composer handle their own Escape first. A dialog's reaches here from outside.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (event.key === "Escape" && !event.defaultPrevented && openTask) closeTask();
  };

  // Models are on the cards, so a finished version has no Staff of its own.
  const pastView = search.view === "plan" || search.view === "test" ? search.view : "run";
  const phases =
    plan || past ? (
      <ToggleGroup
        aria-label={gt`Studio phase`}
        value={[past ? pastView : view]}
        onValueChange={([next]) => {
          if (next !== undefined)
            go({
              view: next as StudioView,
              task: next === "test" ? undefined : search.task,
              version: past?.number,
            });
        }}
      >
        <Toggle value="plan">
          <T context="studio phase">Plan</T>
        </Toggle>
        {past ? null : (
          <Toggle value="staff">
            <T context="studio phase, assigning models to tasks">Staff</T>
          </Toggle>
        )}
        <Toggle value="run">
          <T context="studio phase">Run</T>
        </Toggle>
        <Toggle value="test">
          <T context="studio phase, trying out what was built">Test</T>
        </Toggle>
      </ToggleGroup>
    ) : null;
  const versions =
    state.phase === "ready" ? (
      <VersionMenu
        board={board}
        shown={past ?? version}
        controller={controller}
        onShow={(number) => go(number === version.number ? {} : { view: "run", version: number })}
        onStartNext={startNext}
      />
    ) : null;
  const header = (
    <>
      <StudioHeader>
        <div className="flex min-w-0 flex-1 gap-2">
          {picker}
          {versions ? <div className="flex min-w-0 max-md:hidden">{versions}</div> : null}
        </div>
        <div className="flex shrink-0 justify-center max-md:hidden">{phases}</div>
        {plan && !past ? (
          <div className="flex flex-1 items-center justify-end gap-2">
            <Select
              value={board.runtimeMode}
              onValueChange={(mode) => {
                if (mode !== null) applyChange(controller, setRuntimeMode(mode as RuntimeMode));
              }}
            >
              <SelectTrigger
                size="sm"
                className="w-auto max-md:hidden"
                aria-label={gt`What agents may do without asking`}
              >
                <SelectValue>{resolveRuntimeModeOption(board.runtimeMode, m).label}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {runtimeModeOptions.map((mode) => {
                  const option = resolveRuntimeModeOption(mode, m);
                  return (
                    <SelectItem key={mode} value={mode}>
                      <span className="flex flex-col py-0.5">
                        {option.label}
                        <span className="text-xs text-muted-foreground">{option.description}</span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectPopup>
            </Select>
            {run !== null && isRunOpen(board) ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  title={busy ? gt`Agents are still at work.` : undefined}
                  onClick={() => applyChange(controller, closeRun)}
                >
                  <SquareIcon />
                  <T>End run</T>
                </Button>
                <Button
                  size="sm"
                  variant={run.status === "paused" ? "default" : "outline"}
                  onClick={() => applyChange(controller, setPaused(run.status !== "paused"))}
                >
                  {run.status === "paused" ? <PlayIcon /> : <PauseIcon />}
                  {run.status === "paused" ? <T>Resume</T> : <T>Pause</T>}
                </Button>
              </>
            ) : (guided && run === null) ||
              // Finished work is tested or built on here. Running it again belongs to Staff and Run.
              (finished && (view === "plan" || view === "test")) ? null : (
              <>
                {missing > 0 ? (
                  <span className="text-xs text-muted-foreground max-2xl:hidden">
                    {gt`Tasks without a model: ${missing}`}
                  </span>
                ) : null}
                <Button
                  size="sm"
                  variant={run === null ? "default" : "outline"}
                  disabled={missing > 0}
                  onClick={() => void start()}
                >
                  <PlayIcon />
                  {run === null ? <T>Start</T> : <T>Run again</T>}
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="flex-1" />
        )}
      </StudioHeader>
      {versions ? (
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2 md:hidden">
          {versions}
          {guided && !past ? null : phases}
        </div>
      ) : null}
    </>
  );

  if (state.phase === "loading")
    return (
      <>
        {header}
        <p role="status" className="p-6 text-sm text-muted-foreground">
          {state.error === null || connection === "connecting" || connection === "connected" ? (
            <T>Opening the studio…</T>
          ) : (
            state.error
          )}
        </p>
      </>
    );
  if (state.phase === "unreadable")
    return (
      <>
        {header}
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              <T>This project's board can't be read</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>
                <Var>{STAGEROW_BOARD_PATH}</Var> is damaged or comes from a newer version. Fix or
                delete the file, then try again.
              </T>
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => void controller.refresh()}>
              <T>Try again</T>
            </Button>
          </EmptyContent>
        </Empty>
      </>
    );

  if (past)
    return (
      <div
        className="flex min-h-0 flex-1 flex-col bg-background"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented && search.task)
            go({ view: pastView, version: past.number });
        }}
      >
        {header}
        <PastVersion
          key={past.number}
          project={project}
          environmentLabel={environment?.label ?? project.environmentId}
          version={past}
          board={board}
          controller={controller}
          entries={entries}
          view={pastView}
          taskId={search.task}
          onOpenTask={(task) => go({ view: pastView, version: past.number, task })}
          page={search.page}
          onPage={(page) => go({ view: "test", version: past.number, page })}
          onLeave={() => go({})}
          onTestNow={testNow}
        />
      </div>
    );

  const brief = planning ? (
    <PlanBrief
      key={planningVersion}
      studioId={studioKey(project)}
      projectTitle={project.title}
      version={planningVersion}
      leavesVersion={leaving}
      controller={controller}
      entries={entries}
      preferred={board.orchestrator?.modelSelection ?? null}
      onCancel={board.orchestrator === null ? null : () => setComposing(null)}
      onStarted={() => {
        setComposing(null);
        // The address may still name a view of the version before.
        if (leaving) go({});
      }}
    />
  ) : (
    <PlanChat
      environmentId={project.environmentId}
      state={state}
      controller={controller}
      nextVersion={finished ? version.number + 1 : null}
      onStartOver={() => setComposing(finished ? "version" : "plan")}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" onKeyDown={closeOnEscape}>
      {header}
      {guided ? (
        <StudioGuide {...guide} onLeave={() => setWalkthrough(studioKey(project), false)} />
      ) : finished && plan ? (
        <VersionReady
          version={version}
          testing={view === "test"}
          onTest={() => go({ view: "test" })}
          onStartNext={startNext}
        />
      ) : null}
      {state.error ? (
        <p role="alert" className="border-b px-4 py-2 text-xs text-destructive-foreground">
          {state.error}
        </p>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active }) => setDragged(active.data.current?.selection ?? null)}
        onDragCancel={() => setDragged(null)}
        onDragEnd={({ over }) => {
          if (over !== null && dragged !== null)
            applyChange(controller, assignModel([String(over.id)], dragged));
          setDragged(null);
        }}
      >
        <div className="relative flex min-h-0 flex-1 overflow-hidden max-md:flex-col">
          {view === "plan" ? (
            <div
              className={
                plan
                  ? "flex min-h-0 w-[26rem] shrink-0 flex-col overflow-y-auto border-e max-md:h-1/2 max-md:w-full max-md:border-e-0 max-md:border-b"
                  : "mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-y-auto"
              }
            >
              {brief}
            </div>
          ) : null}
          {plan && view === "test" ? (
            <TestPane
              project={project}
              environmentLabel={environment?.label ?? project.environmentId}
              state={state}
              controller={controller}
              page={search.page}
              onPage={(page) => go({ view: "test", page })}
            />
          ) : plan ? (
            <StudioBoard
              id={studioKey(project)}
              version={version.number}
              plan={plan}
              board={board}
              controller={controller}
              environmentId={project.environmentId}
              entries={entries}
              openTaskId={openTask?.id ?? null}
              dragging={dragged !== null}
              onOpenTask={openTaskById}
            />
          ) : null}
          {plan && view !== "plan" && view !== "test" ? (
            <aside
              aria-label={view === "staff" ? gt`Models and usage` : gt`Run and usage`}
              className="flex w-72 shrink-0 flex-col border-s max-md:h-2/5 max-md:w-full max-md:overflow-y-auto max-md:border-s-0 max-md:border-t"
            >
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 max-md:flex-none max-md:overflow-visible">
                {view === "staff" ? (
                  <ModelDock entries={entries} board={board} controller={controller} />
                ) : run === null ? (
                  <p className="text-sm text-muted-foreground">
                    <T>Nothing has run yet. Give every task a model, then press Start.</T>
                  </p>
                ) : (
                  <RunPanel
                    plan={plan}
                    board={board}
                    controller={controller}
                    environmentId={project.environmentId}
                    onOpenTask={(taskId) => go({ view, task: taskId })}
                  />
                )}
              </div>
              <div className="max-h-1/2 shrink-0 overflow-y-auto overscroll-contain border-t p-4 max-md:max-h-none max-md:overflow-visible">
                <UsagePanel entries={entries} board={board} />
              </div>
            </aside>
          ) : null}
          {openTask ? (
            <TaskDrawer
              key={openTask.id}
              task={openTask}
              state={state}
              controller={controller}
              environmentId={project.environmentId}
              workspaceRoot={project.workspaceRoot}
              entries={entries}
              onClose={closeTask}
              onOpenPage={(page) => go({ view: "test", page })}
            />
          ) : null}
        </div>
        {createPortal(
          <DragOverlay dropAnimation={null}>
            {dragged ? <DraggedModel entries={entries} selection={dragged} /> : null}
          </DragOverlay>,
          portalContainer ?? document.body,
        )}
      </DndContext>
      {guided ? <StudioGuideFooter {...guide} /> : null}
    </div>
  );
}
