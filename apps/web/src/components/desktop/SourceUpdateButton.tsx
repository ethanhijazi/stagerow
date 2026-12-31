import { useAtomValue } from "@effect/atom-react";
import { ArrowUpCircleIcon, XIcon } from "lucide-react";
import { part, plural, T, useGT } from "gt-react";
import { useEffect, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { runningThreadCountAtom } from "../sidebar/UpdateEverythingDialog";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";

/** Updates a copy of the app that its launcher script runs from source. Other builds never offer it. */
export function SourceUpdateButton() {
  // Quitting the app stops only this computer's agents.
  const running = useAtomValue(runningThreadCountAtom(usePrimaryEnvironmentId() ?? ""));
  return <SourceUpdatePill running={running} />;
}

export function SourceUpdatePill({ running }: { readonly running: number }) {
  const gt = useGT();
  const [available, setAvailable] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The desktop process finds updates.
  useEffect(() => {
    const bridge = window.desktopBridge?.sourceUpdate;
    if (!bridge) return;
    let received = false;
    const unsubscribe = bridge.onAvailable((commit) => {
      received = true;
      setAvailable(commit);
    });
    void bridge.getAvailable().then(
      (commit) => {
        if (!received) setAvailable(commit);
      },
      () => undefined,
    );
    return () => {
      received = true;
      unsubscribe();
    };
  }, []);

  if (available === null || available === dismissed) return null;

  const update = async () => {
    if (running > 0) {
      const confirmed = await requestConfirmDialog(
        `${gt`Update Stagerow now?`}\n\n${gt`${plural(
          { count: running },
          {
            one: part`${{ count: running }} running thread will be interrupted.`,
            other: part`${{ count: running }} running threads will be interrupted.`,
          },
        )}`}`,
      );
      if (!confirmed) return;
    }
    setIsUpdating(true);
    const quitting = await window.desktopBridge?.sourceUpdate?.apply().catch(() => false);
    if (quitting) return;
    setIsUpdating(false);
    toastManager.add({ type: "error", title: gt`Could not update Stagerow` });
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--workspace-controls-top)+var(--workspace-topbar-height)+--spacing(2))] z-40 flex justify-center">
      <div
        role="status"
        className="surface-glass pointer-events-auto flex items-center gap-1 rounded-full border border-border/60 p-1 shadow-sm"
      >
        <Button size="sm-pill" disabled={isUpdating} onClick={() => void update()}>
          <ArrowUpCircleIcon />
          {isUpdating ? <T>Closing to update…</T> : <T>Update Stagerow</T>}
        </Button>
        <Button
          size="icon-sm-pill"
          variant="ghost"
          aria-label={gt`Dismiss`}
          disabled={isUpdating}
          onClick={() => setDismissed(available)}
        >
          <XIcon />
        </Button>
      </div>
    </div>
  );
}
