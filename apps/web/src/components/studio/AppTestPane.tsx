import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { AppTestProject, AppTestRun, AppTestState } from "@t3tools/contracts/appTest";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { T, useGT, Var } from "gt-react";
import { CheckIcon, ExternalLinkIcon, PlayIcon, SquareIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { appTestEnvironment } from "../../state/appTest";
import { useAtomCommand } from "../../state/use-atom-command";
import { CommandBlock } from "../CommandBlock";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { TaskClock } from "./taskStatus";
import { TestNotice } from "./TestNotice";
import { TestSimulator } from "./TestSimulator";

const XCODE_URL = "https://apps.apple.com/app/xcode/id497799835?mt=12";

/** Builds the Apple app the team made and opens it, or says what that still needs. */
export function AppTestPane({
  project,
  environmentLabel,
  board,
  state,
  app,
  fixing,
  onAskAgent,
}: {
  readonly project: EnvironmentProject;
  readonly environmentLabel: string;
  readonly board: StagerowBoard;
  readonly state: AppTestState;
  readonly app: AppTestProject;
  /** The test an agent was last asked about; a later failure can go to another agent. */
  readonly fixing: string | null;
  readonly onAskAgent: (output: string, testedAt: string) => Promise<void>;
}) {
  const gt = useGT();
  const { environmentId } = project;
  const target = { environmentId, input: { projectId: project.id } };
  const check = useAtomCommand(appTestEnvironment.check);
  const start = useAtomCommand(appTestEnvironment.start);
  const cancel = useAtomCommand(appTestEnvironment.cancel);
  const allowed = useAtomValue(appTestEnvironment.start.permissionAtom(environmentId));
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);

  const { run } = state;
  const active = run !== null && run.endedAt === null;
  if (state.readiness !== "ready" && !active)
    return (
      <SetupNotice state={state} environmentLabel={environmentLabel}>
        <Button
          variant="outline"
          disabled={checking}
          onClick={() => {
            setChecking(true);
            void check(target).finally(() => setChecking(false));
          }}
        >
          {checking ? <T>Checking…</T> : <T>Check again</T>}
        </Button>
      </SetupNotice>
    );

  const testButton = (label: ReactNode) => (
    <Button
      disabled={!allowed}
      title={allowed ? undefined : gt`You do not have permission to run commands here.`}
      onClick={() => void start(target)}
    >
      <PlayIcon />
      {label}
    </Button>
  );
  let content: ReactNode;
  if (run === null || run.phase === "cancelled")
    content = (
      <TestNotice
        title={run === null ? gt`Try your app` : gt`Test cancelled`}
        body={
          <>
            <p>
              <T>
                Stagerow builds the app with Xcode on <Var>{environmentLabel}</Var>, then opens it.
                The first build can take several minutes.
              </T>
            </p>
            <p dir="ltr" className="mt-2 font-mono text-xs wrap-anywhere">
              {app.path}
            </p>
          </>
        }
      >
        {testButton(<T context="button, builds and opens the app">Test</T>)}
      </TestNotice>
    );
  else if (active)
    content = (
      <Progress run={run} environmentLabel={environmentLabel}>
        <Button variant="outline" disabled={!allowed} onClick={() => void cancel(target)}>
          <SquareIcon />
          <T>Cancel</T>
        </Button>
      </Progress>
    );
  else if (run.failure !== null)
    content = (
      <Failure run={run} output={run.failure.output}>
        {testButton(<T>Test again</T>)}
        {fixing !== run.startedAt ? (
          <Button
            variant="outline"
            disabled={asking}
            onClick={() => {
              setAsking(true);
              void onAskAgent(run.failure?.output ?? "", run.startedAt).finally(() =>
                setAsking(false),
              );
            }}
          >
            <T>Ask an agent to fix it</T>
          </Button>
        ) : null}
      </Failure>
    );
  else if (run.simulator !== null)
    content = (
      <>
        <div className="flex shrink-0 items-center gap-3 border-b px-4 py-2">
          <p dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium">
            {run.appName}
            <span className="ms-2 font-normal text-muted-foreground">{run.simulator.name}</span>
          </p>
          {testButton(<T>Test again</T>)}
        </div>
        <TestSimulator
          key={run.startedAt}
          environmentId={environmentId}
          environmentLabel={environmentLabel}
          threadId={board.orchestrator?.threadId ?? null}
          simulator={run.simulator}
          startedAt={run.startedAt}
        />
      </>
    );
  else
    content = (
      <TestNotice
        title={gt`${run.appName ?? ""} is open`}
        body={
          <T>
            It opened in its own window on <Var>{environmentLabel}</Var>. Mac apps can't be shown
            inside Stagerow.
          </T>
        }
      >
        {testButton(<T>Test again</T>)}
      </TestNotice>
    );

  return content;
}

/** One thing to do next. Nothing here is done for the user. */
function SetupNotice({
  state,
  environmentLabel,
  children,
}: {
  readonly state: AppTestState;
  readonly environmentLabel: string;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  switch (state.readiness) {
    case "not_mac":
      return (
        <TestNotice
          title={gt`Testing this app needs a Mac`}
          body={
            <T>
              This project is on <Var>{environmentLabel}</Var>, which is not a Mac. Apple's tools
              only run on macOS, so open the project from Stagerow on a Mac to test it.
            </T>
          }
        >
          {children}
        </TestNotice>
      );
    case "not_selected":
      return (
        <TestNotice
          title={gt`Xcode is installed but not switched on`}
          body={
            <>
              <T>
                Your Mac still uses Apple's smaller command line tools. Open Terminal on{" "}
                <Var>{environmentLabel}</Var>, run this, then check again.
              </T>
              <div className="mt-3 text-start">
                <CommandBlock command={`sudo xcode-select -s "${state.xcodePath}"`} />
              </div>
            </>
          }
        >
          {children}
        </TestNotice>
      );
    case "not_set_up":
      return (
        <TestNotice
          title={gt`Finish setting up Xcode`}
          body={
            <T>
              Open Xcode once on <Var>{environmentLabel}</Var>, accept the license and let it
              install what it asks for. Then check again.
            </T>
          }
        >
          {children}
        </TestNotice>
      );
    case "no_simulator":
      return (
        <TestNotice
          title={gt`Add an iPhone simulator`}
          body={
            <T>
              On <Var>{environmentLabel}</Var>, open Xcode, go to Settings, then Components, and
              press Get next to iOS. It is a download of several gigabytes.
            </T>
          }
        >
          {children}
        </TestNotice>
      );
    default:
      return (
        <TestNotice
          title={gt`Install Xcode to test this app`}
          body={
            <T>
              Xcode is Apple's free app for building iPhone and Mac apps. It needs to be on{" "}
              <Var>{environmentLabel}</Var>. It is a very large download, so make sure that Mac has
              plenty of free space, about 50 GB to be safe. When it is installed, open it once, then
              check again.
            </T>
          }
        >
          <Button render={<a href={XCODE_URL} target="_blank" rel="noreferrer" />}>
            <ExternalLinkIcon />
            <T>Get Xcode</T>
          </Button>
          {children}
        </TestNotice>
      );
  }
}

function Progress({
  run,
  environmentLabel,
  children,
}: {
  readonly run: AppTestRun;
  readonly environmentLabel: string;
  readonly children: ReactNode;
}) {
  const steps = [
    { phase: "preparing", label: <T>Reading the project</T> },
    { phase: "building", label: <T>Building the app</T> },
    ...(run.platform === "macos"
      ? []
      : [{ phase: "starting_simulator", label: <T>Starting the simulator</T> }]),
    { phase: "opening", label: <T>Opening the app</T> },
  ];
  const current = steps.findIndex(({ phase }) => phase === run.phase);
  return (
    <div className="m-auto flex w-full max-w-sm flex-col gap-5 p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 dir="auto" className="min-w-0 truncate text-lg font-semibold">
          {run.appName ?? <T>Testing your app</T>}
        </h2>
        <span className="text-xs text-muted-foreground tabular-nums">
          <TaskClock startedAt={run.startedAt} endedAt={null} />
        </span>
      </div>
      <ol aria-live="polite" className="flex flex-col gap-3 text-sm">
        {steps.map(({ phase, label }, index) => (
          <li
            key={phase}
            aria-current={index === current ? "step" : undefined}
            className={cn("flex items-center gap-2.5", index > current && "text-muted-foreground")}
          >
            <span aria-hidden className="flex size-4 items-center justify-center">
              {index < current ? (
                <CheckIcon className="size-4 text-success" />
              ) : index === current ? (
                <Spinner size="xs" />
              ) : (
                <span className="size-1.5 rounded-full bg-foreground/20" />
              )}
            </span>
            {label}
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground text-pretty">
        <T>
          This runs on <Var>{environmentLabel}</Var> and goes on if you leave this page.
        </T>
      </p>
      <div>{children}</div>
    </div>
  );
}

function Failure({
  run,
  output,
  children,
}: {
  readonly run: AppTestRun;
  readonly output: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="m-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <h2 className="text-lg font-semibold">
        {run.failure?.step === "build" ? (
          <T>The app did not build</T>
        ) : run.failure?.step === "project" ? (
          <T>Xcode could not read the project</T>
        ) : run.failure?.step === "simulator" ? (
          <T>The simulator did not start</T>
        ) : (
          <T>The app was built but did not open</T>
        )}
      </h2>
      {output === "" ? null : (
        <pre
          dir="ltr"
          tabIndex={0}
          className="max-h-80 overflow-y-auto rounded-md border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere"
        >
          {output}
        </pre>
      )}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
