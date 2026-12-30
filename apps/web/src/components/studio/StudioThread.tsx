import type { ScopedThreadRef } from "@t3tools/contracts/environment";

// Not lazy: a Suspense boundary that hides the chat while it loads breaks the composer's editor.
import WorkflowThreadPane from "../workflows/WorkflowThreadPane";

/** The agent's own chat, composer included. */
export function StudioThread({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  return (
    <WorkflowThreadPane
      key={threadRef.threadId}
      viaEnvironmentId={threadRef.environmentId}
      threadRef={threadRef}
    />
  );
}
