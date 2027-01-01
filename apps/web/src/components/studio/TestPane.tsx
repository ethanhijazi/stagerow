import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  StagerowController,
  StagerowState,
} from "@t3tools/client-runtime/stagerow/controller";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { appTestEnvironment } from "../../state/appTest";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { AppTestPane } from "./AppTestPane";
import { OutputFiles } from "./OutputFiles";
import { reportedPaths, useStudioOutputs } from "./studioOutputs";
import { StudioThread } from "./StudioThread";
import { studioKey } from "./studios";
import { TestNotice, TestToolbar } from "./TestNotice";
import { PageNotReady, WebPagePreview } from "./WebPagePreview";

type TestTab = "page" | "app" | "files";

/** An agent outside the plan that was asked for help from here. */
type Helper =
  | {
      readonly kind: "build";
      readonly threadId: ThreadId;
      /** The test it was asked about. */
      readonly testedAt: string;
    }
  | { readonly kind: "page"; readonly threadId: ThreadId };

/** The agent last asked for each project, kept while the user looks elsewhere. */
const helpers = new Map<string, Helper>();

/** What the team made, ready to use: its web pages, its Apple app and every file. */
export function TestPane({
  project,
  environmentLabel,
  state,
  controller,
  copy = null,
  page: wantedPage,
  onPage,
}: {
  readonly project: EnvironmentProject;
  readonly environmentLabel: string;
  readonly state: Pick<StagerowState, "board" | "manifest">;
  readonly controller: StagerowController;
  /** An earlier version's files, to look at in place of the project's own. */
  readonly copy?: {
    readonly root: string;
    /** Asks for the copy again, as the server may have removed it. */
    readonly reopen: () => void;
  } | null;
  /** The page to show, when one was asked for. */
  readonly page: string | undefined;
  readonly onPage: (path: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId } = project;
  const workspaceRoot = copy?.root ?? project.workspaceRoot;
  const target = { environmentId, input: { projectId: project.id } };
  const app = useEnvironmentQuery(copy === null ? appTestEnvironment.state(target) : null, m);
  const checkApp = useAtomCommand(appTestEnvironment.check);
  const [picked, setPicked] = useState<TestTab | null>(null);
  const [asking, setAsking] = useState(false);
  const key = studioKey(project);
  const [helper, setHelper] = useState(() => (copy === null ? helpers.get(key) : null) ?? null);
  const showHelper = (next: Helper | null) => {
    if (next === null) helpers.delete(key);
    else helpers.set(key, next);
    setHelper(next);
  };
  const helperRun = useQuietThreadShell(
    helper === null ? null : scopeThreadRef(environmentId, helper.threadId),
  )?.latestRun;
  const outputs = useStudioOutputs(
    { environmentId, workspaceRoot },
    reportedPaths(state, project.workspaceRoot),
    // A task or a helper that finished may have made new files.
    `${state.manifest?.updatedAt}:${helperRun?.runId}:${helperRun?.status}`,
  );

  const ask = async (work: () => Promise<Helper>) => {
    setAsking(true);
    try {
      showHelper(await work());
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`That did not go through`,
        description: cause instanceof Error ? cause.message : String(cause),
      });
    }
    setAsking(false);
  };
  const checkAgain = (
    <Button
      variant="outline"
      disabled={outputs.isPending}
      onClick={() => {
        outputs.refresh();
        if (copy === null) void checkApp(target);
        else copy.reopen();
      }}
    >
      {outputs.isPending ? <T>Checking…</T> : <T>Check again</T>}
    </Button>
  );

  const files = outputs.data?.files ?? [];
  const found = outputs.data?.pages ?? [];
  const wanted =
    wantedPage === undefined
      ? undefined
      : (found.find(({ path }) => path === wantedPage) ??
        (files.includes(wantedPage) ? { path: wantedPage, opens: true } : undefined));
  const page = wanted ?? found[0];
  const pages = found.filter(({ opens }) => opens);
  const appProject = app.data?.project ?? null;
  const tabs: ReadonlyArray<TestTab> = [
    ...(page !== undefined || outputs.data?.needsServer === true ? (["page"] as const) : []),
    ...(appProject !== null ? (["app"] as const) : []),
    ...(files.length > 0 ? (["files"] as const) : []),
  ];
  const suggested: TestTab | undefined =
    wanted !== undefined || page?.opens === true ? "page" : appProject !== null ? "app" : tabs[0];
  const tab = picked !== null && tabs.includes(picked) ? picked : suggested;
  // Which one to show first depends on both, unless a page is there to open.
  const looking =
    (outputs.data === null && outputs.error === null) ||
    (copy === null && app.data === null && app.error === null && suggested !== "page");

  const picker =
    tabs.length < 2 ? null : (
      <ToggleGroup
        aria-label={gt`What to test`}
        value={tab === undefined ? [] : [tab]}
        onValueChange={([next]) => {
          if (next !== undefined) setPicked(next as TestTab);
        }}
      >
        {tabs.includes("page") ? (
          <Toggle value="page">
            <T context="tab, the web page or browser game the team made">Web page</T>
          </Toggle>
        ) : null}
        {tabs.includes("app") ? (
          <Toggle value="app">
            <T context="tab, the iPhone or Mac app the team made">App</T>
          </Toggle>
        ) : null}
        {tabs.includes("files") ? (
          <Toggle value="files">
            <T context="tab, every file the team made">Files</T>
            <span className="text-muted-foreground tabular-nums">{files.length}</span>
          </Toggle>
        ) : null}
      </ToggleGroup>
    );

  let content: ReactNode;
  if (looking)
    content = (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        <T>Looking at your project…</T>
      </p>
    );
  else if (tab === undefined)
    content =
      outputs.error !== null ? (
        <TestNotice title={gt`Could not check this project`} body={outputs.error}>
          {checkAgain}
        </TestNotice>
      ) : (
        <TestNotice
          title={copy === null ? gt`Nothing to test yet` : gt`Nothing to test`}
          body={
            copy !== null ? (
              <T>
                None of the files this version's team reported are in the copy. Files that Git
                ignores, such as built web pages, are never copied.
              </T>
            ) : (
              <T>
                Web pages, iPhone and Mac apps, and every other file your team makes show up here.
              </T>
            )
          }
        >
          {copy === null ? checkAgain : null}
        </TestNotice>
      );
  else if (tab === "page")
    content =
      page?.opens === true ? (
        <WebPagePreview
          environmentId={environmentId}
          workspaceRoot={workspaceRoot}
          page={page}
          pages={pages}
          tabs={picker}
          onSelect={onPage}
        />
      ) : (
        <>
          {picker === null ? null : <TestToolbar tabs={picker} />}
          <PageNotReady
            path={page?.path ?? null}
            asked={helper?.kind === "page" && !helperRun?.completedAt}
            asking={asking}
            onAsk={
              copy !== null
                ? null
                : () =>
                    void ask(async () => ({
                      kind: "page",
                      threadId: await controller.makeOpenable(),
                    }))
            }
          >
            {pages[0] === undefined ? (
              copy === null ? (
                checkAgain
              ) : null
            ) : (
              <Button variant="outline" onClick={() => onPage(pages[0]!.path)}>
                <T>Show the page that opens</T>
              </Button>
            )}
          </PageNotReady>
        </>
      );
  else if (tab === "app" && app.data !== null && appProject !== null)
    content = (
      <AppTestPane
        project={project}
        tabs={picker}
        environmentLabel={environmentLabel}
        board={state.board}
        state={app.data}
        app={appProject}
        fixing={helper?.kind === "build" ? helper.testedAt : null}
        onAskAgent={(output, testedAt) =>
          ask(async () => ({
            kind: "build",
            threadId: await controller.fixBuild(output),
            testedAt,
          }))
        }
      />
    );
  else
    content = (
      <>
        {picker === null ? null : <TestToolbar tabs={picker} />}
        <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-3xl p-6 max-md:p-4">
            <h2 className="text-base font-semibold">
              <T>Files your team made</T>
            </h2>
            <p className="mt-1 mb-4 text-sm text-pretty text-muted-foreground">
              {tabs.length === 1 ? (
                <T>There is no web page or app to open here. Pick a file to look at it.</T>
              ) : (
                <T>Pick a file to look at it.</T>
              )}
            </p>
            <OutputFiles
              environmentId={environmentId}
              workspaceRoot={workspaceRoot}
              paths={files}
              present={files}
              onOpenPage={(path) => {
                setPicked("page");
                onPage(path);
              }}
            />
          </div>
        </div>
      </>
    );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 max-md:flex-col">
      <section
        aria-label={gt`Test`}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
      >
        {content}
      </section>
      {helper !== null ? (
        <section
          aria-label={gt`Agent helping out`}
          className="flex min-h-0 w-[26rem] shrink-0 flex-col border-s max-md:h-1/2 max-md:w-full max-md:border-s-0 max-md:border-t"
        >
          <header className="flex h-10 shrink-0 items-center gap-2 border-b px-4 text-sm">
            <h2 className="min-w-0 flex-1 truncate font-medium">
              {helper.kind === "build" ? (
                <T>Agent fixing the build</T>
              ) : (
                <T>Agent making the page open</T>
              )}
            </h2>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Close`}
              onClick={() => showHelper(null)}
            >
              <XIcon />
            </Button>
          </header>
          <StudioThread threadRef={scopeThreadRef(environmentId, helper.threadId)} />
        </section>
      ) : null}
    </div>
  );
}
