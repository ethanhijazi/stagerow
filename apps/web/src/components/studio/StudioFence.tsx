import { T } from "gt-react";
import { ChevronRightIcon, ClipboardCheckIcon, NetworkIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Plans and reports are for the board, so the chat keeps their JSON folded away. */
export function StudioFence({
  kind,
  writing,
  children,
}: {
  readonly kind: "plan" | "report";
  readonly writing: boolean;
  readonly children: ReactNode;
}) {
  const Icon = kind === "plan" ? NetworkIcon : ClipboardCheckIcon;
  return (
    <details className="group/fence my-2 rounded-lg border bg-card">
      <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <Icon aria-hidden className="size-4 text-muted-foreground" />
        <span className="flex-1">
          {kind === "plan" ? (
            writing ? (
              <T>Writing the plan…</T>
            ) : (
              <T>Plan for the board</T>
            )
          ) : writing ? (
            <T>Writing the report…</T>
          ) : (
            <T>Task report</T>
          )}
        </span>
        <ChevronRightIcon
          aria-hidden
          className="size-4 text-muted-foreground transition-transform group-open/fence:rotate-90 motion-reduce:transition-none"
        />
      </summary>
      <div className="px-3 pb-1">{children}</div>
    </details>
  );
}
