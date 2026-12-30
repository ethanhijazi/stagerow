import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  StagerowController,
  StagerowState,
} from "@t3tools/client-runtime/stagerow/controller";
import { planFixPrompt } from "@t3tools/client-runtime/stagerow/prompts";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { T, useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { Button } from "../ui/button";
import { Menu, MenuTrigger } from "../ui/menu";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { describeSelection } from "./studio.logic";
import { StudioModelIcon, StudioModelMenu } from "./StudioModelMenu";
import { StudioThread } from "./StudioThread";

/** Half-written briefs, kept while the user looks elsewhere. */
const briefs = new Map<string, string>();

export function PlanBrief({
  studioId,
  projectTitle,
  controller,
  entries,
  preferred,
  onCancel,
  onStarted,
}: {
  readonly studioId: string;
  readonly projectTitle: string;
  readonly controller: StagerowController;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly preferred: ModelSelection | null;
  readonly onCancel: (() => void) | null;
  readonly onStarted: () => void;
}) {
  const gt = useGT();
  const [brief, setBrief] = useState(() => briefs.get(studioId) ?? "");
  const [picked, setPicked] = useState<ModelSelection | null>(preferred);
  const [sending, setSending] = useState(false);
  const first = entries.find((entry) => entry.models.length > 0);
  const firstModel = first?.models[0];
  const selection =
    picked ??
    (first && firstModel ? { instanceId: first.instanceId, model: firstModel.slug } : null);
  const described = selection && describeSelection(entries, selection);
  const ready = selection !== null && brief.trim() !== "" && !sending;

  const submit = async () => {
    if (!ready || selection === null) return;
    setSending(true);
    const sent = await controller
      .startPlanning(brief.trim(), selection)
      .catch((error: unknown) => ({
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
    briefs.delete(studioId);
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
          {gt`What should the team build in ${projectTitle}?`}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">
          <T>
            One model acts as the orchestrator. It talks the project through with you, then lays it
            out as tasks you can staff with any model you have connected.
          </T>
        </p>
      </div>
      <Textarea
        autoFocus
        size="lg"
        rows={7}
        value={brief}
        aria-label={gt`Project brief`}
        placeholder={gt`A landing page for a trailer rental company: hero, pricing table, booking form that emails us, and a short launch video script.`}
        onChange={(event) => {
          setBrief(event.target.value);
          briefs.set(studioId, event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          void submit();
        }}
      />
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
  onStartOver,
}: {
  readonly environmentId: EnvironmentId;
  readonly state: StagerowState;
  readonly controller: StagerowController;
  readonly onStartOver: () => void;
}) {
  const { orchestrator } = state.board;
  if (orchestrator === null) return null;
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-4 text-sm">
        <h2 className="min-w-0 flex-1 truncate font-medium">
          <T>Orchestrator</T>
        </h2>
        <Button size="xs" variant="ghost-muted" onClick={onStartOver}>
          <T>New plan</T>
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
          <T>A new plan is ready. It goes on the board when the current run ends.</T>
        </p>
      ) : null}
      <StudioThread threadRef={scopeThreadRef(environmentId, orchestrator.threadId)} />
    </section>
  );
}
