import { taskStatus } from "@t3tools/client-runtime/stagerow/engine";
import { projectHasReadyProvider } from "@t3tools/client-runtime/state/new-thread-project";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CircleAlertIcon, MessageSquareIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { CHAT_HOME_PATH } from "../../chatHome";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { readNewThreadProjectRef } from "../../lib/newThreadProject";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useAgentThreadShells, useProjects, useVisibleThreadShells } from "../../state/entities";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { StudioProjectIcon } from "../studio/StudioProjectIcon";
import { isStudioBusy, studioFor, studioKey, useStudioState } from "../studio/studios";
import { useOpenStudio } from "../studio/useOpenStudio";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { SidebarInset, useSidebar } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { openCreateProject } from "./createProjectDialogStore";
import { StagerowLogo } from "./StagerowLogo";
import { homeRelativePath, recentProjects } from "./start.logic";

const RECENT_PROJECTS = 6;

/** What the app opens to: start a project, or go on with one. */
export function StartPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  // The team's work counts as use of its project, though its chats are listed nowhere.
  const threads = [...useVisibleThreadShells(), ...useAgentThreadShells()];
  const recents = recentProjects(useProjects(), threads, RECENT_PROJECTS);
  const { hideWhileShown } = useSidebar();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hides the app sidebar while the start screen is open and brings it back after
  useEffect(() => hideWhileShown(), [hideWhileShown]);

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt({ context: "the home screen" })`Home`)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron}>
        <div className="ms-auto">
          <Button variant="ghost-muted" onClick={() => void navigate({ to: CHAT_HOME_PATH })}>
            <MessageSquareIcon />
            <T>Open chat</T>
          </Button>
        </div>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto px-6 py-10 max-md:px-4 max-md:py-6">
        <div className="mx-auto flex min-h-full w-full max-w-[600px] flex-col justify-center max-md:justify-start">
          <h1>
            <StagerowLogo className="h-[46px] w-auto max-md:h-9" />
          </h1>
          <p className="mt-4 mb-7 max-w-[46ch] text-base text-pretty text-muted-foreground max-md:mb-6">
            <T>
              Describe what you want built, give each part to one of your AI models, and watch them
              work.
            </T>
          </p>
          <NoAgentNote />
          <button
            type="button"
            onClick={openCreateProject}
            className="flex w-full cursor-pointer items-center gap-4 rounded-2xl bg-primary px-5 py-4.5 text-start text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground motion-reduce:transition-none max-md:px-4"
          >
            <PlusIcon aria-hidden className="size-6.5 shrink-0" />
            <span className="min-w-0">
              <span className="block text-lg font-bold tracking-tight">
                <T>Create project</T>
              </span>
              <span className="block text-sm opacity-90">
                <T>Plan it, staff it, run it. We'll walk you through.</T>
              </span>
            </span>
          </button>
          {recents.length > 0 ? (
            <section aria-labelledby="recent-projects" className="mt-9 max-md:mt-7">
              <h2 id="recent-projects" className="mb-1.5 px-2.5 text-sm font-semibold max-md:px-1">
                <T>Recent projects</T>
              </h2>
              <ul>
                {recents.map(({ project, usedAt }) => (
                  <RecentProjectRow
                    key={studioKey(project)}
                    project={project}
                    usedAt={usedAt}
                    machine={
                      environments.length > 1
                        ? (environments.find(
                            (environment) => environment.environmentId === project.environmentId,
                          )?.label ?? null)
                        : null
                    }
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </SidebarInset>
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
    <div className="mb-3.5">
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

function RecentProjectRow({
  project,
  usedAt,
  machine,
}: {
  readonly project: EnvironmentProject;
  readonly usedAt: string;
  readonly machine: string | null;
}) {
  const gt = useGT();
  const openStudio = useOpenStudio();
  const openThread = useNewThreadHandler();
  const projectRef = { environmentId: project.environmentId, projectId: project.id };
  const used = <UsedAt at={usedAt} />;

  const openChat = () =>
    void openThread(readNewThreadProjectRef(projectRef)).catch(() =>
      toastManager.add(stackedThreadToast({ type: "error", title: gt`Failed to open project` })),
    );

  return (
    <li className="relative flex min-h-14 items-center gap-3 rounded-lg px-2.5 hover:bg-accent/50 max-md:px-1">
      <StudioProjectIcon project={project} className="size-7.5" />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => void openStudio(projectRef)}
          className="block max-w-full cursor-pointer truncate text-start text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        >
          <span dir="auto">{project.title}</span>
        </button>
        <span className="flex min-w-0 gap-2 text-xs text-muted-foreground">
          {machine === null ? null : (
            <span dir="auto" className="max-w-1/2 shrink-0 truncate">
              {machine}
            </span>
          )}
          <span dir="ltr" className="min-w-0 truncate font-mono">
            {homeRelativePath(project.workspaceRoot)}
          </span>
        </span>
      </div>
      <span className="shrink-0 text-xs text-muted-foreground">
        {isStudioBusy(studioKey(project)) ? (
          <RunProgress project={project} otherwise={used} />
        ) : (
          used
        )}
      </span>
      <div className="relative z-10 shrink-0">
        <Button
          variant="ghost-muted"
          size="xs"
          aria-label={gt`Chat in ${{ project: project.title }}`}
          onClick={openChat}
        >
          <MessageSquareIcon />
          <span className="max-md:hidden">
            <T context="button, opens the chat">Chat</T>
          </span>
        </Button>
      </div>
    </li>
  );
}

function UsedAt({ at }: { readonly at: string }) {
  const time = useRelativeTimeState(at);
  return time.status === "relative" ? time.label : null;
}

/** Only for projects this browser already keeps going, so the page never reads other boards. */
function RunProgress({
  project,
  otherwise,
}: {
  readonly project: EnvironmentProject;
  readonly otherwise: ReactNode;
}) {
  const gt = useGT();
  const [controller] = useState(() => studioFor(project));
  const { board } = useStudioState(controller);
  if (board.plan === null || board.run === null || board.run.status === "completed")
    return otherwise;
  const done = board.plan.tasks.filter((task) => taskStatus(board, task) === "done").length;
  return (
    <span className="flex items-center gap-1.5 text-info-foreground">
      <span aria-hidden className="size-1.5 rounded-full bg-info" />
      {gt`${done} of ${board.plan.tasks.length} done`}
    </span>
  );
}
