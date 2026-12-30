import { activityByProvider } from "@t3tools/client-runtime/stagerow/engine";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { planUsageWindows, remainingPercent } from "@t3tools/shared/usageLimits";
import { formatDuration, formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { T, useGT, useLocale, useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { StudioModelIcon } from "./StudioModelMenu";

/** What each subscription has left, and what this project's runs did with it. */
export function UsagePanel({
  entries,
  board,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly board: StagerowBoard;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const now = Date.parse(useNowMinute());
  const activity = activityByProvider(board);

  return (
    <section aria-label={gt`Subscriptions and usage`} className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">
          <T>Subscriptions & Usage</T>
        </h2>
        <Link
          to="/usage"
          className="rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <T>All usage</T>
        </Link>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          <T>Usage appears here once a provider is connected.</T>
        </p>
      ) : null}
      {entries.map((entry) => {
        const windows = planUsageWindows(
          entry.driverKind,
          entry.snapshot.usageLimits?.windows ?? [],
        );
        const work = activity.get(entry.instanceId);
        const facts =
          work === undefined
            ? []
            : [
                ...(work.running > 0 ? [gt`${work.running} running`] : []),
                ...(work.tasks > 0
                  ? [
                      gt`Finished: ${work.tasks - work.failed}`,
                      ...(work.failed > 0 ? [gt`Failed: ${work.failed}`] : []),
                      gt`Time: ${formatDuration(work.durationMs, m)}`,
                    ]
                  : []),
              ];
        const tokens = work === undefined ? 0 : work.inputTokens + work.outputTokens;
        return (
          <div key={entry.instanceId} className="flex flex-col gap-1.5 text-xs">
            <div className="flex items-center gap-2">
              <StudioModelIcon entry={entry} />
              <span className="min-w-0 flex-1 truncate text-sm">{entry.displayName}</span>
              {entry.snapshot.auth.label ? (
                <span dir="auto" className="max-w-32 truncate text-muted-foreground">
                  {entry.snapshot.auth.label}
                </span>
              ) : null}
            </div>
            {windows.slice(0, 3).map((window) => {
              const remaining = Math.round(remainingPercent(window));
              const resets = formatResetsIn(window, now, m);
              return (
                <div key={window.id}>
                  <div className="flex justify-between gap-2 text-muted-foreground">
                    <span className="truncate">{window.label}</span>
                    <span className="shrink-0 tabular-nums">
                      <span className="text-foreground">{gt`${remaining}% left`}</span>
                    </span>
                  </div>
                  <div
                    role="meter"
                    aria-label={window.label}
                    aria-valuenow={remaining}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="mt-1 h-1 overflow-hidden rounded-full bg-foreground/10"
                  >
                    <div
                      className={cn(
                        "h-full rounded-full",
                        remaining <= 10
                          ? "bg-destructive"
                          : remaining <= 25
                            ? "bg-warning"
                            : "bg-foreground/70",
                      )}
                      style={{ width: `${remaining}%` }}
                    />
                  </div>
                  {resets ? <p className="mt-0.5 text-muted-foreground">{resets}</p> : null}
                </div>
              );
            })}
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground tabular-nums">
              {facts.length === 0 ? <T>No tasks in this project yet.</T> : null}
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
              {tokens > 0 ? (
                <span>
                  {gt`Tokens: ${formatTokens(tokens, locale)}${work?.tokensPartial ? "+" : ""}`}
                </span>
              ) : work !== undefined && work.tasks > 0 ? (
                <T>Tokens not reported</T>
              ) : null}
            </p>
          </div>
        );
      })}
    </section>
  );
}
