import { part, plural, T, useGT } from "gt-react";
import { LockIcon, PlayIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import type { GuideStep } from "./studio.logic";

const STEP_NUMBER = { plan: 1, staff: 2, run: 3, test: 4 } as const;

export interface StudioGuideProps {
  readonly step: GuideStep;
  readonly view: keyof typeof STEP_NUMBER;
  /** Tasks nobody does yet. */
  readonly missing: number;
  /** What the version on the board is called. */
  readonly versionTitle: string;
  /** The version that can start now that this one is done. */
  readonly nextVersion: number | null;
  readonly onBack: () => void;
  /** Null while the step ends with something on the page itself, such as Plan it. */
  readonly onNext: (() => void) | null;
}

function useNextLabel({ step, view, missing, nextVersion }: StudioGuideProps) {
  const gt = useGT();
  const blocked = view !== "plan" && step !== "connect" && missing > 0;
  const label =
    step === "connect" ? (
      <T>Set up an agent</T>
    ) : step === "ready" ? (
      <>
        <PlayIcon />
        <T>Start</T>
      </>
    ) : step === "done" ? (
      <T>Next: Test</T>
    ) : step === "test" ? (
      gt`Start Version ${{ number: nextVersion ?? 2 }}`
    ) : view === "plan" ? (
      <T>Next: Staff</T>
    ) : (
      <T>Next: Run</T>
    );
  return {
    label,
    hint: blocked
      ? gt`${plural(
          { count: missing },
          {
            one: part`${{ count: missing }} task still needs a model`,
            other: part`${{ count: missing }} tasks still need a model`,
          },
        )}`
      : null,
  };
}

/** Says what to do on the studio screen under it. The screens themselves are the studio's own. */
export function StudioGuide({
  onLeave,
  ...props
}: StudioGuideProps & { readonly onLeave: () => void }) {
  const gt = useGT();
  const { step, view, versionTitle, onBack, onNext } = props;
  const { label, hint } = useNextLabel(props);
  const number = STEP_NUMBER[view];
  const { title, body } = useGuideText(step, versionTitle);
  const finished = step === "running" || step === "done" || step === "test";
  return (
    <section
      aria-label={gt`Walkthrough`}
      className="grid shrink-0 grid-cols-[auto_1fr_auto] items-center gap-x-7 border-b bg-card px-4 py-3.5 max-md:grid-cols-[1fr_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:pt-2 max-md:pb-3"
    >
      <div className="flex min-w-26 flex-col gap-2 max-md:flex-row max-md:items-center max-md:gap-3">
        <p className="text-xs font-semibold whitespace-nowrap text-primary">
          {gt`Step ${{ step: number }} of ${{ total: 4 }}`}
        </p>
        <div aria-hidden className="flex gap-1 max-md:w-20">
          {[1, 2, 3, 4].map((segment) => (
            <span
              key={segment}
              className={cn(
                "h-1.5 flex-1 rounded-xs",
                segment <= number ? "bg-primary" : "bg-foreground/15",
              )}
            />
          ))}
        </div>
      </div>
      <div aria-live="polite" className="min-w-0 max-md:order-last max-md:col-span-2">
        <h2 className="text-base font-bold tracking-tight">{title}</h2>
        <div className="max-w-[78ch] text-sm text-pretty text-muted-foreground">{body}</div>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost-muted" onClick={onLeave}>
          {finished ? (
            <T context="button, closes the walkthrough at its end">Finish</T>
          ) : (
            <>
              <span className="max-md:hidden">
                <T>Skip walkthrough</T>
              </span>
              <span className="md:hidden">
                <T context="button, closes the walkthrough">Skip</T>
              </span>
            </>
          )}
        </Button>
        <Button variant="outline" className="max-md:hidden" onClick={onBack}>
          <T context="button, the step before">Back</T>
        </Button>
        {hint ? (
          <span className="max-w-28 text-end text-xs text-muted-foreground max-md:hidden">
            {hint}
          </span>
        ) : null}
        {onNext ? (
          <Button className="max-md:hidden" disabled={hint !== null} onClick={onNext}>
            {label}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/** Back and next within reach of a thumb. */
export function StudioGuideFooter(props: StudioGuideProps) {
  const { onBack, onNext } = props;
  const { label, hint } = useNextLabel(props);
  return (
    <div className="shrink-0 border-t bg-card pb-safe md:hidden">
      <div className="flex gap-2.5 px-3.5 py-2.5">
        <Button variant="outline" size="touch" onClick={onBack}>
          <T context="button, the step before">Back</T>
        </Button>
        {onNext ? (
          <Button size="touch" className="min-w-0 flex-1" disabled={hint !== null} onClick={onNext}>
            {hint ?? label}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function useGuideText(
  step: GuideStep,
  versionTitle: string,
): { readonly title: string; readonly body: ReactNode } {
  const gt = useGT();
  switch (step) {
    case "connect":
      return {
        title: gt`No AI agent is signed in yet`,
        body: (
          <T>The studio needs one, such as Claude Code or Codex. Your project is saved here.</T>
        ),
      };
    case "describe":
      return {
        title: gt`Tell the orchestrator what to build`,
        body: (
          <T>
            Pick the model that will do the planning, describe what you want in your own words, then
            press Plan it.
          </T>
        ),
      };
    case "change":
      return {
        title: gt`Say what should change`,
        body: (
          <T>
            Your project stays as it is and the team builds on it. Describe what to add, change or
            fix, then press Plan it.
          </T>
        ),
      };
    case "planning":
      return {
        title: gt`The orchestrator is working on your plan`,
        body: (
          <T>Answer its questions in the chat. The tasks show up here when the plan is ready.</T>
        ),
      };
    case "review":
      return {
        title: gt`Your plan is ready`,
        body: (
          <T>
            Read through the tasks. To change one, tell the orchestrator in the chat and the board
            updates.
          </T>
        ),
      };
    case "staff":
      return {
        title: gt`Choose who does each task`,
        body: (
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span className="flex items-start gap-2">
              <PlusIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <T>The model you add to a task is the AI that does that task.</T>
            </span>
            <span className="flex items-start gap-2">
              <span
                aria-hidden
                className="mt-px flex size-4.5 shrink-0 items-center justify-center rounded-full bg-warning text-black"
              >
                <LockIcon className="size-2.5" />
              </span>
              <T>A lock is an approval gate: later tasks wait until you say the work is good.</T>
            </span>
          </div>
        ),
      };
    case "unstaffed":
      return {
        title: gt`Almost ready to start`,
        body: <T>Every task needs a model first. Go back to Staff to choose the rest.</T>,
      };
    case "ready":
      return {
        title: gt`Everything is ready to start`,
        body: <T>Press Start and each task begins as soon as the tasks before it are done.</T>,
      };
    case "running":
      return {
        title: gt`Your team is working`,
        body: (
          <T>
            Watch the tasks move along the board. Keep Stagerow open so the next ones can start.
          </T>
        ),
      };
    case "done":
      return {
        title: gt`${{ version: versionTitle }} is ready`,
        body: <T>Open a task on the board to see what was made, or go on to Test to try it.</T>,
      };
    case "test":
      return {
        title: gt`Try what your team built`,
        body: (
          <>
            <T>Stagerow builds the app and opens it, so you can use it like anyone else would.</T>{" "}
            <T>When you want something changed or added, start the next version.</T>
          </>
        ),
      };
  }
}
