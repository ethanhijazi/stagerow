import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  StagerowController,
  StagerowState,
} from "@t3tools/client-runtime/stagerow/controller";
import { isGated, taskRunOf, taskStatus } from "@t3tools/client-runtime/stagerow/engine";
import { workspacePath, workspacePaths } from "@t3tools/client-runtime/stagerow/manifest";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { StagerowTask } from "@t3tools/contracts/stagerow";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ExternalLinkIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { useThreadStructureValue } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { OutputFiles } from "./OutputFiles";
import { describeSelection } from "./studio.logic";
import { useStudioOutputs } from "./studioOutputs";
import { StudioThread } from "./StudioThread";
import { useNeedsAnswer } from "./TaskCard";
import { taskStatusStyle } from "./taskStatus";

type DrawerTab = "output" | "files" | "brief";

/** Joined, so the drawer renders again only when the list itself changes. */
const changedPaths = (structure: ThreadStructure | null): string =>
  structure === null
    ? ""
    : structure.turnItems
        .flatMap((item) =>
          item.type !== "file_change"
            ? []
            : item.changes === undefined
              ? [item.fileName]
              : item.changes.map((change) => change.path),
        )
        .join("\n");

export function TaskDrawer({
  task,
  state,
  controller,
  environmentId,
  workspaceRoot,
  entries,
  onClose,
  onOpenPage,
  filesRoot = workspaceRoot,
  filesNote,
}: {
  readonly task: StagerowTask;
  readonly state: Pick<StagerowState, "board" | "manifest">;
  /** Null for a finished version, which nothing can change. */
  readonly controller: StagerowController | null;
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly onClose: () => void;
  /** Shows a web page in the Test view. */
  readonly onOpenPage: (path: string) => void;
  /** The folder the files are opened from, when not the project's own. Null while that is made. */
  readonly filesRoot?: string | null;
  /** What to know about the files listed. */
  readonly filesNote?: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const { board } = state;
  const run = taskRunOf(board, task.id);
  const status = taskStatus(board, task);
  const needsAnswer = useNeedsAnswer(environmentId, board, task.id);
  const [picked, setPicked] = useState<DrawerTab | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tab = picked ?? (run === null ? "brief" : "output");
  const threadRef = run === null ? null : scopeThreadRef(environmentId, run.threadId);
  const live = useThreadStructureValue(threadRef, changedPaths);
  const result = run && state.manifest?.tasks.find((entry) => entry.taskId === task.id);
  const files = [
    ...new Set([
      ...(run?.files ?? []),
      ...workspacePaths(live === "" ? [] : live.split("\n"), workspaceRoot),
    ]),
  ];
  const assets = result?.assets.map((asset) => workspacePath(asset, workspaceRoot) ?? asset) ?? [];
  const present =
    useStudioOutputs(
      { environmentId, workspaceRoot: filesRoot ?? workspaceRoot },
      tab === "files" && filesRoot !== null ? [...files, ...assets] : null,
    ).data?.files ?? [];
  const fileList = (paths: ReadonlyArray<string>) => (
    <OutputFiles
      environmentId={environmentId}
      workspaceRoot={filesRoot ?? workspaceRoot}
      paths={paths}
      present={filesRoot === null ? [] : present}
      onOpenPage={onOpenPage}
    />
  );
  const { icon: StatusIcon, label, className } = taskStatusStyle(status, controller === null);
  const model = run && describeSelection(entries, run.modelSelection);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      setFeedback(null);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`That did not go through`,
        description: error instanceof Error ? error.message : String(error),
      });
    }
    setBusy(false);
  };

  return (
    <aside
      aria-label={task.title}
      data-task-drawer
      className="absolute inset-y-0 end-0 z-30 flex w-[min(42rem,100%)] flex-col border-s bg-background shadow-2xl transition-transform duration-200 ease-out starting:translate-x-full motion-reduce:transition-none"
    >
      <header className="flex shrink-0 flex-col gap-3 border-b px-4 pt-3 pb-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="text-base leading-snug font-semibold text-balance">
              {task.title}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span
                className={cn(
                  "flex items-center gap-1.5",
                  needsAnswer ? "text-warning-foreground" : className,
                )}
              >
                <StatusIcon aria-hidden className="size-3.5" />
                {needsAnswer ? gt`Needs your answer` : m(label)}
              </span>
              <span dir="auto">{task.department}</span>
              {model ? <span>{model.name}</span> : null}
              {run && run.attempt > 1 ? <span>{gt`Attempt ${run.attempt}`}</span> : null}
            </p>
          </div>
          {threadRef && controller ? (
            <Button
              size="xs"
              variant="ghost-muted"
              render={
                <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(threadRef)} />
              }
            >
              <ExternalLinkIcon />
              <T>Open thread</T>
            </Button>
          ) : null}
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
            <XIcon />
          </Button>
        </div>
        {run?.error ? (
          <p role="alert" dir="auto" className="text-sm text-destructive-foreground wrap-anywhere">
            {run.error}
          </p>
        ) : null}
        {run && controller && (run.state === "awaiting_approval" || run.state === "failed") ? (
          feedback === null ? (
            <div className="flex flex-wrap gap-2">
              {run.state === "failed" ? (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void act(() => controller.retry(task.id))}
                >
                  <T>Retry</T>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant={run.state === "failed" ? "outline" : "default"}
                disabled={busy}
                onClick={() => void act(() => controller.approve(task.id))}
              >
                {run.state === "failed" ? <T>Accept as is</T> : <T>Approve</T>}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setFeedback("")}>
                <T>Request changes</T>
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (feedback.trim() !== "")
                  void act(() => controller.requestChanges(task.id, feedback.trim()));
              }}
            >
              <Textarea
                autoFocus
                rows={3}
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                aria-label={gt`What should change`}
                placeholder={gt`What should change?`}
              />
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={busy || feedback.trim() === ""}>
                  <T>Send to agent</T>
                </Button>
                <Button size="sm" type="button" variant="ghost" onClick={() => setFeedback(null)}>
                  <T>Cancel</T>
                </Button>
              </div>
            </form>
          )
        ) : null}
        <ToggleGroup
          aria-label={gt`Task details`}
          value={[tab]}
          onValueChange={([next]) => {
            if (next !== undefined) setPicked(next as DrawerTab);
          }}
        >
          <Toggle value="output" disabled={run === null}>
            <T>Output</T>
          </Toggle>
          <Toggle value="files" disabled={run === null}>
            <T>Files & results</T>
            {files.length > 0 ? (
              <span className="text-muted-foreground tabular-nums">{files.length}</span>
            ) : null}
          </Toggle>
          <Toggle value="brief">
            <T>Brief</T>
          </Toggle>
        </ToggleGroup>
      </header>
      {tab === "output" && threadRef ? (
        <StudioThread threadRef={threadRef} closed={controller === null} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {tab === "files" ? (
            <div className="flex flex-col gap-6">
              {result?.summary ? <Prose>{result.summary}</Prose> : null}
              {filesNote !== undefined && files.length + assets.length > 0 ? (
                <p className="max-w-prose text-sm text-pretty text-muted-foreground">{filesNote}</p>
              ) : null}
              <Section title={gt`Modified files`}>
                {files.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {status === "running" ? (
                      <T>No files changed so far.</T>
                    ) : (
                      <T>This task changed no files.</T>
                    )}
                  </p>
                ) : (
                  fileList(files)
                )}
              </Section>
              {assets.length > 0 ? <Section title={gt`Assets`}>{fileList(assets)}</Section> : null}
              {result && result.interfaces.length > 0 ? (
                <Section title={gt`Interface contracts`}>
                  <dl className="flex flex-col gap-3">
                    {result.interfaces.map((contract) => (
                      <div key={contract.name}>
                        <dt dir="ltr" className="font-mono text-xs">
                          {contract.name}
                        </dt>
                        <dd dir="auto" className="mt-0.5 text-sm text-muted-foreground">
                          {contract.description}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Section>
              ) : null}
              {result && result.decisions.length > 0 ? (
                <Section title={gt`Key decisions`}>
                  <Bullets items={result.decisions} />
                </Section>
              ) : null}
              {result && !result.reported ? (
                <p className="text-xs text-muted-foreground">
                  <T>
                    The agent left no report, so this was put together from its last message and its
                    file changes.
                  </T>
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              <Prose>{task.description}</Prose>
              {task.deliverables.length > 0 ? (
                <Section title={gt`Deliverables`}>
                  <Bullets items={task.deliverables} />
                </Section>
              ) : null}
              {task.dependsOn.length > 0 ? (
                <Section title={gt`Depends on`}>
                  <Bullets
                    items={task.dependsOn.map(
                      (id) => board.plan?.tasks.find((other) => other.id === id)?.title ?? id,
                    )}
                  />
                </Section>
              ) : null}
              {task.recommendedTools && task.recommendedTools.length > 0 ? (
                <Section title={gt`Suggested tools`}>
                  <Bullets items={task.recommendedTools} />
                </Section>
              ) : null}
              {isGated(board, task) ? (
                <p className="text-sm text-muted-foreground">
                  <T>What follows this task waits until you approve its work.</T>
                </p>
              ) : null}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Prose({ children }: { readonly children: string }) {
  return (
    <p dir="auto" className="max-w-prose text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
      {children}
    </p>
  );
}

function Bullets({ items }: { readonly items: ReadonlyArray<string> }) {
  return (
    <ul className="flex max-w-prose list-disc flex-col gap-1 ps-4 text-sm">
      {items.map((item) => (
        <li key={item} dir="auto" className="wrap-anywhere">
          {item}
        </li>
      ))}
    </ul>
  );
}
