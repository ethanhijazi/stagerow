import { useAtomValue } from "@effect/atom-react";
import { projectHasReadyProvider } from "@t3tools/client-runtime/state/new-thread-project";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { Link, useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  CalendarCheckIcon,
  CheckIcon,
  CircleAlertIcon,
  Gamepad2Icon,
  GlobeIcon,
  MessageSquareIcon,
  PlusIcon,
} from "lucide-react";
import { type CSSProperties, Fragment, type ReactNode } from "react";

import { CHAT_HOME_PATH } from "../../chatHome";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { readNewThreadProjectRef } from "../../lib/newThreadProject";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useAgentThreadShells, useProjects, useVisibleThreadShells } from "../../state/entities";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { liveShellEnvironmentIdsAtom } from "../../state/shell";
import { StudioProjectIcon } from "../studio/StudioProjectIcon";
import { useBoardPreview } from "../studio/studioProjects";
import { STUDIO_VIEWS } from "../studio/studioSearch";
import { studioKey } from "../studio/studios";
import { useOpenStudio } from "../studio/useOpenStudio";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { SidebarInset, useSidebarVisibility } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BoardSketch, DOT_GRID_CLASS, UnplannedSketch } from "./BoardSketch";
import { openCreateProject, openCreateProjectFrom } from "./createProjectDialogStore";
import { StagerowLogo } from "./StagerowLogo";
import {
  homeRelativePath,
  type ProjectProgress,
  projectProgress,
  type RecentProject,
  recentProjects,
} from "./start.logic";

/** One large, and a row of three. The sidebar lists the rest. */
const PROJECTS_SHOWN = 4;

/** What the app opens to: go on with a project, or start one. */
export function StartPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  // The team's work counts as use of its project, though its chats are listed nowhere.
  const threads = [...useVisibleThreadShells(), ...useAgentThreadShells()];
  const [latest, ...others] = recentProjects(useProjects(), threads, PROJECTS_SHOWN);
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  // Without this, everyone's projects would first look like none at all.
  const loading =
    latest === undefined &&
    live.size === 0 &&
    environments.some(({ connection }) =>
      ["connecting", "connected", "available"].includes(connection.phase),
    );
  const sidebarVisible = useSidebarVisibility();
  const machineOf = ({ project }: RecentProject) =>
    environments.length > 1
      ? (environments.find(({ environmentId }) => environmentId === project.environmentId)?.label ??
        null)
      : null;

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt({ context: "the home screen" })`Home`)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron}>
        {/* The open sidebar has it already. */}
        {sidebarVisible ? null : <StagerowLogo className="h-5 w-auto" />}
        <div className="ms-auto">
          <Button variant="ghost-muted" onClick={() => void navigate({ to: CHAT_HOME_PATH })}>
            <MessageSquareIcon />
            <T>Open chat</T>
          </Button>
        </div>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto">
        {loading ? null : (
          <div className="@container mx-auto flex min-h-full w-full max-w-[1240px] flex-col min-[1900px]:max-w-[1560px] justify-center px-8 pt-6 pb-16 max-md:justify-start max-md:px-4 max-md:pt-4 max-md:pb-8">
            <div className="flex animate-step-in flex-col gap-10 motion-reduce:animate-none max-md:gap-7">
              <div className="flex flex-col gap-6">
                <Heading returning={latest !== undefined} />
                <NoAgentNote />
                {latest ? (
                  <LatestProject
                    key={studioKey(latest.project)}
                    recent={latest}
                    machine={machineOf(latest)}
                  />
                ) : (
                  <HowItWorks />
                )}
              </div>
              {others.length > 0 ? (
                <section aria-labelledby="recent-projects">
                  <h2 id="recent-projects" className="mb-3 text-sm font-semibold">
                    <T>Recent projects</T>
                  </h2>
                  <ul className="grid gap-4 @max-3xl:gap-2 @3xl:grid-cols-3">
                    {others.map((recent) => (
                      <RecentProjectCard
                        key={studioKey(recent.project)}
                        recent={recent}
                        machine={machineOf(recent)}
                      />
                    ))}
                  </ul>
                </section>
              ) : null}
              <Ideas />
            </div>
          </div>
        )}
      </div>
    </SidebarInset>
  );
}

function Heading({ returning }: { readonly returning: boolean }) {
  const createButton = (
    <Button size="xl" variant={returning ? "outline" : "default"} onClick={openCreateProject}>
      <PlusIcon />
      <T>Create project</T>
    </Button>
  );
  const titleClass = "text-3xl font-semibold tracking-tight text-balance @3xl:text-4xl";
  return returning ? (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <h1 className={titleClass}>
        <T>Pick up where you left off</T>
      </h1>
      {createButton}
    </div>
  ) : (
    <div className="flex flex-col items-start gap-5">
      <h1 className={titleClass}>
        <T>What do you want to build?</T>
      </h1>
      {createButton}
    </div>
  );
}

const PHASE_LABELS = {
  plan: msg({ context: "studio phase" })`Plan`,
  staff: msg({ context: "studio phase, assigning models to tasks" })`Staff`,
  run: msg({ context: "studio phase" })`Run`,
  test: msg({ context: "studio phase, trying out what was built" })`Test`,
};

const PHASES = {
  plan: { hue: 290, detail: msg("Say what you want. One model turns it into a list of tasks.") },
  staff: { hue: 255, detail: msg("Choose which of your AI models does each task.") },
  run: { hue: 200, detail: msg("They work through the tasks in order while you watch.") },
  test: { hue: 155, detail: msg("Try what they built, then ask for changes.") },
};

/** The four steps, drawn as the board the user is about to meet. */
function HowItWorks() {
  const m = useMessages();
  return (
    <ol
      className={cn(
        "grid gap-x-10 gap-y-5 rounded-2xl border bg-card/40 p-5 @3xl:grid-cols-4 @3xl:px-8 @3xl:py-12",
        DOT_GRID_CLASS,
      )}
    >
      {STUDIO_VIEWS.map((phase) => (
        <li
          key={phase}
          style={{ "--hue": PHASES[phase].hue } as CSSProperties}
          className="group relative rounded-lg border bg-card [--phase:oklch(0.52_0.12_var(--hue))] dark:[--phase:oklch(0.76_0.12_var(--hue))]"
        >
          {/* The line to the step before. */}
          <span
            aria-hidden
            className="absolute bg-foreground/25 group-first:hidden @max-3xl:-top-5 @max-3xl:left-6 @max-3xl:h-5 @max-3xl:w-px @3xl:top-1/2 @3xl:-left-10 @3xl:h-px @3xl:w-10"
          />
          <h2 className="rounded-t-md bg-(--phase)/14 px-4 py-2 text-sm font-semibold text-(--phase)">
            {m(PHASE_LABELS[phase])}
          </h2>
          <p className="px-4 pt-3 pb-4 text-sm text-pretty text-muted-foreground @3xl:min-h-24">
            {m(PHASES[phase].detail)}
          </p>
        </li>
      ))}
    </ol>
  );
}

const IDEAS = [
  {
    icon: GlobeIcon,
    name: msg("Business website"),
    brief: msg(
      "A website for a small local business: a home page that says what we do, a page of services with prices, photos of our work, and how to reach us. It should look good on a phone.",
    ),
  },
  {
    icon: Gamepad2Icon,
    name: msg("Browser game"),
    brief: msg(
      "A small arcade game that runs in the browser. Simple controls, levels that get harder, sound effects, and a high score it remembers.",
    ),
  },
  {
    icon: CalendarCheckIcon,
    name: msg("Habit tracker"),
    brief: msg(
      "A habit tracker that runs in the browser. I add habits, tick them off each day, and see my streaks and the whole month at a glance.",
    ),
  },
];

/** Dashed, like everything on this page that does not exist yet. */
function Ideas() {
  const m = useMessages();
  return (
    <section aria-labelledby="project-ideas">
      <h2 id="project-ideas" className="mb-3 text-sm font-semibold">
        <T>Or start from an idea</T>
      </h2>
      <ul className="grid gap-4 @max-3xl:gap-2 @3xl:grid-cols-3">
        {IDEAS.map(({ icon: Icon, name, brief }) => (
          <li key={m(name)}>
            <button
              type="button"
              onClick={() => openCreateProjectFrom({ name: m(name), brief: m(brief) })}
              className="flex size-full cursor-pointer items-start gap-3 rounded-xl border border-dashed border-foreground/20 p-4 text-start outline-none hover:border-foreground/40 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <Icon aria-hidden className="mt-0.5 size-4.5 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{m(name)}</span>
                <span className="mt-0.5 line-clamp-2 text-xs text-pretty text-muted-foreground">
                  {m(brief)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Shown once every connected computer is known to have no agent that can work. */
function NoAgentNote() {
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const providers = useEnvironmentProvidersIgnoringCheckedAt();
  const connected = environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const target =
    connected.find((environment) => environment.environmentId === primaryEnvironmentId) ??
    connected[0];
  if (
    target === undefined ||
    !connected.every((environment) => {
      const known = providers.get(environment.environmentId);
      return (
        projectHasReadyProvider(
          true,
          environment.serverConfig === null || known === undefined
            ? undefined
            : { ...environment.serverConfig, providers: known },
          null,
        ) === false
      );
    })
  )
    return null;
  return (
    <div>
      <Alert variant="warning" role="status">
        <CircleAlertIcon />
        <AlertTitle>
          <T>No AI agent is signed in yet</T>
        </AlertTitle>
        <AlertDescription>
          <T>You can create a project now, but planning needs one, such as Claude Code or Codex.</T>
        </AlertDescription>
        <AlertAction>
          <Button
            variant="outline"
            render={
              <Link to="/welcome" search={{ back: true }} hash={`agents:${target.environmentId}`} />
            }
          >
            <T>Set up an agent</T>
          </Button>
        </AlertAction>
      </Alert>
    </div>
  );
}

const STATE_LABELS = {
  unplanned: msg("No plan yet"),
  planning: msg("The plan is being worked out"),
  unstaffed: msg("Some tasks still need a model"),
  ready: msg("Ready to run"),
  approval: msg("Waiting for your approval"),
  failed: msg("A task failed"),
  done: msg("All tasks are done"),
};

const STATE_TONES: Partial<Record<ProjectProgress["state"], string>> = {
  running: "text-info-foreground",
  approval: "text-warning-foreground",
  failed: "text-destructive-foreground",
  done: "text-success-foreground",
};

function ProgressText({ progress }: { readonly progress: ProjectProgress }) {
  const gt = useGT();
  const m = useMessages();
  const { state, done, total } = progress;
  return (
    <span className={STATE_TONES[state] ?? "text-muted-foreground"}>
      {state === "running"
        ? gt`Running, ${{ done }} of ${{ total }} tasks done`
        : state === "paused"
          ? gt`Paused, ${{ done }} of ${{ total }} tasks done`
          : m(STATE_LABELS[state])}
    </span>
  );
}

/** Where the project is among the four steps. */
function StepTrack({ progress }: { readonly progress: ProjectProgress }) {
  const m = useMessages();
  const current = STUDIO_VIEWS.indexOf(progress.stage);
  return (
    <ol className="flex items-start">
      {STUDIO_VIEWS.map((phase, index) => (
        <Fragment key={phase}>
          {index === 0 ? null : (
            <li
              aria-hidden
              className={cn(
                "mt-2.5 h-px min-w-3 flex-1",
                index <= current ? "bg-success" : "bg-foreground/20",
              )}
            />
          )}
          <li
            aria-current={index === current ? "step" : undefined}
            className="flex w-11 flex-col items-center gap-1.5"
          >
            <span
              className={cn(
                "flex size-5 items-center justify-center rounded-full border",
                index < current
                  ? "border-success bg-success text-background"
                  : index === current
                    ? "border-2 border-(--primary-text)"
                    : "border-foreground/25",
              )}
            >
              {index < current ? (
                <CheckIcon aria-hidden className="size-3" strokeWidth={3} />
              ) : index === current ? (
                <span className="size-2 rounded-full bg-(--primary-text)" />
              ) : null}
            </span>
            <span
              className={cn(
                "text-xs",
                index === current ? "font-semibold" : "text-muted-foreground",
              )}
            >
              {m(PHASE_LABELS[phase])}
            </span>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

/** Covers its card, so all of it opens the project. */
function ProjectNameButton({
  title,
  className,
  onClick,
}: {
  readonly title: string;
  readonly className: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "block max-w-full cursor-pointer truncate text-start outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring",
        className,
      )}
    >
      <span dir="auto">{title}</span>
    </button>
  );
}

function useProjectActions(project: EnvironmentProject) {
  const gt = useGT();
  const openStudio = useOpenStudio();
  const openThread = useNewThreadHandler();
  const projectRef = { environmentId: project.environmentId, projectId: project.id };
  return {
    open: (progress: ProjectProgress | null) =>
      void openStudio(projectRef, progress === null ? {} : { view: progress.stage }),
    chat: () =>
      void openThread(readNewThreadProjectRef(projectRef)).catch(() =>
        toastManager.add(stackedThreadToast({ type: "error", title: gt`Failed to open project` })),
      ),
  };
}

function LatestProject({
  recent: { project, usedAt },
  machine,
}: {
  readonly recent: RecentProject;
  readonly machine: string | null;
}) {
  const gt = useGT();
  const board = useBoardPreview(project);
  const progress = board === undefined ? null : projectProgress(board);
  const { open, chat } = useProjectActions(project);
  return (
    <section
      aria-label={project.title}
      className="relative grid overflow-hidden rounded-2xl border bg-card transition-colors hover:border-foreground/25 motion-reduce:transition-none @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
    >
      <div className="flex min-w-0 flex-col gap-6 p-6 max-md:gap-5 max-md:p-4">
        <div className="flex items-center gap-3.5">
          <StudioProjectIcon project={project} className="size-11 rounded-lg text-lg" />
          <div className="min-w-0 flex-1">
            <h2>
              <ProjectNameButton
                title={project.title}
                className="text-xl font-semibold tracking-tight after:rounded-2xl"
                onClick={() => open(progress)}
              />
            </h2>
            <Whereabouts project={project} machine={machine} usedAt={usedAt} />
          </div>
        </div>
        {/* Room is kept while the board is read, so nothing jumps. */}
        <div className="flex min-h-19 flex-col gap-4">
          {progress === null ? null : (
            <>
              <p className="text-sm font-medium">
                <ProgressText progress={progress} />
              </p>
              <StepTrack progress={progress} />
            </>
          )}
        </div>
        <div className="relative z-10 mt-auto flex items-center gap-2 self-start">
          <Button size="xl" onClick={() => open(progress)}>
            {progress?.state === "unplanned" ? (
              <T>Start planning</T>
            ) : progress?.state === "done" ? (
              <T>Test it</T>
            ) : (
              <T>Continue</T>
            )}
          </Button>
          <Button
            size="xl"
            variant="ghost-muted"
            aria-label={gt`Chat in ${{ project: project.title }}`}
            onClick={chat}
          >
            <MessageSquareIcon />
            <T context="button, opens the chat">Chat</T>
          </Button>
        </div>
      </div>
      <div
        className={cn(
          "h-76 @min-[1400px]:h-100 min-w-0 bg-background/60 p-6 @max-3xl:-order-1 @max-3xl:h-44 @max-3xl:border-b @max-3xl:p-4 @3xl:border-s",
          DOT_GRID_CLASS,
        )}
      >
        {board === undefined ? null : board === null || board.plan === null ? (
          <UnplannedSketch>
            <T>The plan will show up here</T>
          </UnplannedSketch>
        ) : (
          <BoardSketch plan={board.plan} board={board} />
        )}
      </div>
    </section>
  );
}

function Whereabouts({
  project,
  machine,
  usedAt,
}: {
  readonly project: EnvironmentProject;
  readonly machine: string | null;
  readonly usedAt: string;
}) {
  return (
    <p className="flex min-w-0 gap-2 text-xs text-muted-foreground">
      {machine === null ? null : (
        <span dir="auto" className="max-w-1/2 shrink-0 truncate">
          {machine}
        </span>
      )}
      <span dir="ltr" className="min-w-0 truncate font-mono">
        {homeRelativePath(project.workspaceRoot)}
      </span>
      <span className="ms-auto shrink-0">
        <UsedAt at={usedAt} />
      </span>
    </p>
  );
}

function RecentProjectCard({
  recent: { project, usedAt },
  machine,
}: {
  readonly recent: RecentProject;
  readonly machine: string | null;
}) {
  const gt = useGT();
  const board = useBoardPreview(project);
  const progress = board === undefined ? null : projectProgress(board);
  const { open, chat } = useProjectActions(project);
  return (
    <li className="relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-foreground/25 motion-reduce:transition-none">
      <div
        aria-hidden
        className={cn("h-26 border-b bg-background/60 p-3 @max-3xl:hidden", DOT_GRID_CLASS)}
      >
        {board === undefined ? null : board === null || board.plan === null ? (
          <UnplannedSketch />
        ) : (
          <BoardSketch small plan={board.plan} board={board} />
        )}
      </div>
      <div className="flex items-center gap-3 p-3">
        <StudioProjectIcon project={project} className="size-8" />
        <div className="min-w-0 flex-1">
          <h3>
            <ProjectNameButton
              title={project.title}
              className="text-sm font-medium after:rounded-xl"
              onClick={() => open(progress)}
            />
          </h3>
          <CardDetail machine={machine}>
            {progress === null ? <UsedAt at={usedAt} /> : <ProgressText progress={progress} />}
          </CardDetail>
        </div>
        <div className="relative z-10 shrink-0">
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label={gt`Chat in ${{ project: project.title }}`}
            onClick={chat}
          >
            <MessageSquareIcon />
          </Button>
        </div>
      </div>
    </li>
  );
}

function CardDetail({
  machine,
  children,
}: {
  readonly machine: string | null;
  readonly children: ReactNode;
}) {
  return (
    <p className="flex min-w-0 gap-2 text-xs text-muted-foreground">
      {machine === null ? null : (
        <span dir="auto" className="max-w-1/2 shrink-0 truncate">
          {machine}
        </span>
      )}
      <span className="min-w-0 truncate">{children}</span>
    </p>
  );
}

function UsedAt({ at }: { readonly at: string }) {
  const time = useRelativeTimeState(at);
  return time.status === "relative" ? time.label : null;
}
