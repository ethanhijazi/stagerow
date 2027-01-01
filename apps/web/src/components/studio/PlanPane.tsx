import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  StagerowController,
  StagerowState,
} from "@t3tools/client-runtime/stagerow/controller";
import { planFixPrompt } from "@t3tools/client-runtime/stagerow/prompts";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { part, plural, T, useGT } from "gt-react";
import { ChevronDownIcon, StickyNoteIcon } from "lucide-react";
import { useState } from "react";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { Button } from "../ui/button";
import { Menu, MenuTrigger } from "../ui/menu";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { describeSelection } from "./studio.logic";
import { studioBriefs } from "./studioBriefs";
import { StudioModelIcon, StudioModelMenu } from "./StudioModelMenu";
import { useStudioNotes } from "./studios";
import { StudioThread } from "./StudioThread";

export function PlanBrief({
  studioId,
  projectTitle,
  version,
  leavesVersion,
  controller,
  entries,
  preferred,
  onCancel,
  onStarted,
}: {
  readonly studioId: string;
  readonly projectTitle: string;
  /** The version the plan is for. */
  readonly version: number;
  /** Sending it finishes the version on the board and starts this one. */
  readonly leavesVersion: boolean;
  readonly controller: StagerowController;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly preferred: ModelSelection | null;
  readonly onCancel: (() => void) | null;
  readonly onStarted: () => void;
}) {
  const gt = useGT();
  const briefKey = version === 1 ? studioId : `${studioId}:${version}`;
  const [brief, setBrief] = useState(() => studioBriefs.get(briefKey) ?? "");
  const [picked, setPicked] = useState<ModelSelection | null>(preferred);
  const [sending, setSending] = useState(false);
  const first = entries.find((entry) => entry.models.length > 0);
  const firstModel = first?.models[0];
  const selection =
    picked ??
    (first && firstModel ? { instanceId: first.instanceId, model: firstModel.slug } : null);
  const described = selection && describeSelection(entries, selection);
  const ready = selection !== null && brief.trim() !== "" && !sending;

  const sharedNotes =
    useStudioNotes(controller)?.notes.filter(({ shared, text }) => shared && text.trim() !== "")
      .length ?? 0;

  const submit = async () => {
    if (!ready || selection === null) return;
    setSending(true);
    const sent = await (
      leavesVersion
        ? controller.startNextVersion(brief.trim(), selection)
        : controller.startPlanning(brief.trim(), selection)
    ).catch((error: unknown) => ({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error),
    }));
    setSending(false);
    if (!sent.ok) {
      toastManager.add({
        type: "error",
        title: gt`Could not start planning`,
        description: sent.error,
      });
      return;
    }
    studioBriefs.delete(briefKey);
    onStarted();
  };

  return (
    <form
      className="m-auto flex w-full max-w-xl flex-col gap-5 p-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-balance">
          {version === 1
            ? gt`What should the team build in ${projectTitle}?`
            : gt`What should change in Version ${{ number: version }}?`}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">
          {version === 1 ? (
            <T>
              One model acts as the orchestrator. It talks the project through with you, then lays
              it out as tasks you can staff with any model you have connected.
            </T>
          ) : (
            <T>
              A new orchestrator takes over with everything it needs: what was built, which files it
              is in, what was decided and what is unfinished. It looks at the project first, then
              plans only what you ask for here.
            </T>
          )}
        </p>
      </div>
      <Textarea
        autoFocus
        size="lg"
        rows={7}
        value={brief}
        aria-label={gt`Project brief`}
        placeholder={
          version === 1
            ? gt`A landing page for a trailer rental company: hero, pricing table, booking form that emails us, and a short launch video script.`
            : gt`Ask for a phone number in the booking form, add a page with photos of every trailer, and fix the menu on phones.`
        }
        onChange={(event) => {
          setBrief(event.target.value);
          studioBriefs.set(briefKey, event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          void submit();
        }}
      />
      {sharedNotes > 0 ? (
        <p className="-mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <StickyNoteIcon aria-hidden className="size-3.5 shrink-0" />
          {gt`${plural(
            { count: sharedNotes },
            {
              one: part`The note you shared on the board goes with it.`,
              other: part`The ${{ count: sharedNotes }} notes you shared on the board go with it.`,
            },
          )}`}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Menu>
          <MenuTrigger
            render={<Button type="button" variant="outline" aria-label={gt`Orchestrator model`} />}
          >
            {described?.entry ? <StudioModelIcon entry={described.entry} /> : null}
            <span className="max-w-48 truncate">{described?.name ?? <T>Choose a model</T>}</span>
            <ChevronDownIcon />
          </MenuTrigger>
          <StudioModelMenu entries={entries} onPick={setPicked} />
        </Menu>
        <span className="text-xs text-muted-foreground">
          <T>Orchestrator</T>
        </span>
        <div className="ms-auto flex gap-2">
          {onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              <T>Cancel</T>
            </Button>
          ) : null}
          <Button type="submit" disabled={!ready}>
            {sending ? <T>Starting…</T> : <T>Plan it</T>}
          </Button>
        </div>
      </div>
    </form>
  );
}

export function PlanChat({
  environmentId,
  state,
  controller,
  nextVersion,
  onStartOver,
}: {
  readonly environmentId: EnvironmentId;
  readonly state: StagerowState;
  readonly controller: StagerowController;
  /** The version a finished one leads to. Null while the plan can still change. */
  readonly nextVersion: number | null;
  readonly onStartOver: () => void;
}) {
  const gt = useGT();
  const { orchestrator } = state.board;
  if (orchestrator === null) return null;
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-4 text-sm">
        <h2 className="min-w-0 flex-1 truncate font-medium">
          <T>Orchestrator</T>
        </h2>
        <Button size="xs" variant="ghost-muted" onClick={onStartOver}>
          {nextVersion === null ? <T>New plan</T> : gt`Start Version ${{ number: nextVersion }}`}
        </Button>
      </header>
      {state.planIssues.length > 0 ? (
        <div role="alert" className="flex flex-col items-start gap-2 border-b p-4 text-xs">
          <p className="text-warning-foreground">
            <T>The last plan can't go on the board:</T>
          </p>
          <ul className="list-disc ps-4 text-muted-foreground">
            {state.planIssues.slice(0, 5).map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
          <Button
            size="xs"
            variant="outline"
            onClick={() => void controller.messageOrchestrator(planFixPrompt(state.planIssues))}
          >
            <T>Ask it to fix the plan</T>
          </Button>
        </div>
      ) : null}
      {state.planHeld ? (
        <p role="status" className="border-b p-4 text-xs text-muted-foreground">
          {nextVersion === null ? (
            <T>A new plan is ready. End the run to put it on the board.</T>
          ) : (
            gt`This version is finished, so a new plan can't replace it. Start Version ${{ number: nextVersion }} and ask for it there.`
          )}
        </p>
      ) : null}
      <StudioThread threadRef={scopeThreadRef(environmentId, orchestrator.threadId)} />
    </section>
  );
}
