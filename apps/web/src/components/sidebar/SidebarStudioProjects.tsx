import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import { CircleAlertIcon, EllipsisIcon, MessageCircleIcon, PlusIcon } from "lucide-react";
import { lazy, memo, Suspense, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { observeResize } from "~/lib/observeResize";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { readLocalApi } from "../../localApi";
import { useAgentThreadShells } from "../../state/entities";
import { openCreateProject } from "../start/createProjectDialogStore";
import { StudioProjectIcon } from "../studio/StudioProjectIcon";
import { studioAttention, type StudioAttention } from "../studio/studioAttention";
import { useStudioProjects } from "../studio/studioProjects";
import { studioKey, useOpenedBoard } from "../studio/studios";
import { useOpenStudio } from "../studio/useOpenStudio";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebarMobile,
} from "../ui/sidebar";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";

const ProjectPictureDialog = lazy(() =>
  import("../studio/ProjectPictureDialog").then((module) => ({
    default: module.ProjectPictureDialog,
  })),
);

const EXPANDED_KEY = "stagerow:sidebar:projects-expanded";

/** Shows the whole name on hover, only when it is cut off. */
function ProjectName({ name }: { readonly name: string }) {
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  return (
    <SharedTooltipTrigger
      render={
        <span
          ref={(node) => {
            if (node === null) return;
            return observeResize(node, () =>
              setCutOffName(node.scrollWidth > node.clientWidth ? name : null),
            );
          }}
          dir="auto"
          className="min-w-0 flex-1 truncate"
        />
      }
      label={name}
      align="start"
      disabled={cutOffName !== name}
    >
      {name}
    </SharedTooltipTrigger>
  );
}

const ATTENTION_LABEL = {
  answer: msg("Needs your answer"),
  approval: msg("Awaiting Approval"),
  failed: msg("Failed"),
  reply: msg("The orchestrator replied"),
};

/** A team's chats are in no list, so its project's row says when one waits, and leads there. */
function AttentionButton({
  project,
  attention,
  onOpen,
}: {
  readonly project: EnvironmentProject;
  readonly attention: StudioAttention;
  readonly onOpen: () => void;
}) {
  const m = useMessages();
  const navigate = useNavigate();
  const openStudio = useOpenStudio();
  const { kind, title, open } = attention;
  const label =
    kind === "reply" ? m(ATTENTION_LABEL.reply) : `${m(ATTENTION_LABEL[kind])}: ${title}`;
  const Icon = kind === "reply" ? MessageCircleIcon : CircleAlertIcon;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={label}
          onClick={() => {
            onOpen();
            const { environmentId } = project;
            void ("threadId" in open
              ? navigate({
                  to: "/$environmentId/$threadId",
                  params: { environmentId, threadId: open.threadId },
                })
              : openStudio({ environmentId, projectId: project.id }, open));
          }}
        />
      }
    >
      <Icon
        className={
          kind === "failed"
            ? "text-destructive-foreground"
            : kind === "reply"
              ? "text-info-foreground"
              : "text-warning-foreground"
        }
      />
    </SharedTooltipTrigger>
  );
}

function ProjectRow({
  project,
  threads,
  current,
  collapsed,
  onOpen,
  onOpenMenu,
}: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly current: boolean;
  /** The section is closed. A project that waits on the user stays in sight. */
  readonly collapsed: boolean;
  readonly onOpen: () => void;
  readonly onOpenMenu: (
    project: EnvironmentProject,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => Promise<void>;
}) {
  const gt = useGT();
  const openStudio = useOpenStudio();
  const attention = studioAttention(threads, useOpenedBoard(studioKey(project)));
  if (collapsed && attention === null) return null;
  return (
    <SidebarMenuItem
      className="group/studio-project"
      onContextMenu={(event) => {
        event.preventDefault();
        void onOpenMenu(
          project,
          { x: event.clientX, y: event.clientY },
          contextMenuSourceOf(event),
        );
      }}
    >
      <SidebarMenuButton
        isActive={current}
        aria-current={current ? "page" : undefined}
        onClick={() => {
          onOpen();
          void openStudio({ environmentId: project.environmentId, projectId: project.id });
        }}
      >
        <StudioProjectIcon project={project} className="size-5" />
        <ProjectName name={project.title} />
        {/* Room for the buttons, so they never cover the name. */}
        <span
          aria-hidden
          className="hidden w-5 shrink-0 group-has-[:focus-visible]/studio-project:block group-hover/studio-project:block pointer-coarse:block"
        />
        {attention ? <span aria-hidden className="w-5 shrink-0" /> : null}
      </SidebarMenuButton>
      <span className="absolute inset-y-0 right-1 flex items-center">
        <span className="opacity-0 group-has-[:focus-visible]/studio-project:opacity-100 group-hover/studio-project:opacity-100 pointer-coarse:opacity-100">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-haspopup="menu"
            aria-label={gt`Options for ${{ project: project.title }}`}
            onClick={(event) => {
              const { left, bottom } = event.currentTarget.getBoundingClientRect();
              void onOpenMenu(project, { x: left, y: bottom }, contextMenuSourceOf(event));
            }}
          >
            <EllipsisIcon />
          </Button>
        </span>
        {attention ? (
          <AttentionButton project={project} attention={attention} onOpen={onOpen} />
        ) : null}
      </span>
    </SidebarMenuItem>
  );
}

/** The projects a team works in. Each opens its board. */
export const SidebarStudioProjects = memo(function SidebarStudioProjects({
  onOpenSettings,
}: {
  readonly onOpenSettings: (projectRef: ScopedProjectRef) => void;
}) {
  const gt = useGT();
  const { projects, currentKey } = useStudioProjects();
  const threads = useAgentThreadShells();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const [expanded, setExpanded] = useLocalStorage(EXPANDED_KEY, true, Schema.Boolean);
  const [pictureKey, setPictureKey] = useState<string | null>(null);
  const pictured = projects.find((project) => studioKey(project) === pictureKey);

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };
  const createProject = () => {
    closeMobileSidebar();
    openCreateProject();
  };
  const openMenu = async (
    project: EnvironmentProject,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => {
    const api = readLocalApi();
    if (!api) return;
    const picked = await settlePromise(() =>
      api.contextMenu.show(
        [
          { id: "picture", label: gt`Change picture`, icon: "pencil" },
          { id: "settings", label: gt`Project settings`, icon: "settings" },
        ],
        position,
        source,
      ),
    );
    if (picked._tag === "Failure") return;
    if (picked.value === "picture") setPictureKey(studioKey(project));
    if (picked.value === "settings")
      onOpenSettings({ environmentId: project.environmentId, projectId: project.id });
  };

  return (
    <SidebarGroup data-testid="sidebar-studio-projects">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <CollapsibleSectionHeader expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <T context="sidebar section that lists the projects a team of agents works on">
              Project
            </T>
          </CollapsibleSectionHeader>
        </div>
        <SidebarHeaderIconButton label={gt`Create project`} onClick={createProject}>
          <PlusIcon />
        </SidebarHeaderIconButton>
      </div>
      <SidebarMenu>
        {projects.map((project) => {
          const key = studioKey(project);
          return (
            <ProjectRow
              key={key}
              project={project}
              threads={threads.filter(
                (thread) =>
                  thread.projectId === project.id && thread.environmentId === project.environmentId,
              )}
              current={key === currentKey}
              collapsed={!expanded}
              onOpen={closeMobileSidebar}
              onOpenMenu={openMenu}
            />
          );
        })}
        {expanded && projects.length === 0 ? (
          <SidebarMenuItem>
            <SidebarMenuButton onClick={createProject}>
              <PlusIcon />
              <span>
                <T>Create project</T>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ) : null}
      </SidebarMenu>
      {pictured ? (
        <Suspense fallback={null}>
          <ProjectPictureDialog project={pictured} onClose={() => setPictureKey(null)} />
        </Suspense>
      ) : null}
    </SidebarGroup>
  );
});
