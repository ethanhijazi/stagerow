import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T } from "gt-react";

// Not lazy: a Suspense boundary that hides the chat while it loads breaks the composer's editor.
import WorkflowThreadPane from "../workflows/WorkflowThreadPane";

/** The agent's own chat, composer included unless it belongs to a finished version. */
export function StudioThread({
  threadRef,
  closed = false,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly closed?: boolean;
}) {
  return (
    <WorkflowThreadPane
      key={threadRef.threadId}
      viaEnvironmentId={threadRef.environmentId}
      threadRef={threadRef}
      closedNote={
        closed ? (
          <p className="px-4 py-3 text-center text-sm text-muted-foreground">
            <T>This chat belongs to a finished version, so it is closed.</T>
          </p>
        ) : undefined
      }
    />
  );
}
