import type { StagerowTaskStatus } from "@t3tools/client-runtime/stagerow/engine";
import { msg, type Msg } from "gt-react";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  CirclePauseIcon,
  type LucideIcon,
} from "lucide-react";

import { useNowSecond } from "../../hooks/useNowSecond";

const TASK_STATUS: Record<
  StagerowTaskStatus,
  { readonly label: string | Msg; readonly icon: LucideIcon; readonly className: string }
> = {
  queued: { label: msg("Queued"), icon: CircleIcon, className: "text-muted-foreground" },
  waiting: {
    label: msg("Waiting on Dependencies"),
    icon: CircleDashedIcon,
    className: "text-muted-foreground",
  },
  running: { label: msg("Running"), icon: CircleDotIcon, className: "text-info-foreground" },
  awaiting_approval: {
    label: msg("Awaiting Approval"),
    icon: CirclePauseIcon,
    className: "text-warning-foreground",
  },
  done: { label: msg("Done"), icon: CircleCheckIcon, className: "text-success-foreground" },
  failed: {
    label: msg("Failed"),
    icon: CircleAlertIcon,
    className: "text-destructive-foreground",
  },
};

/** In a finished version nothing is waiting for the user or for other work any more. */
export function taskStatusStyle(status: StagerowTaskStatus, finishedVersion: boolean) {
  if (finishedVersion) {
    if (status === "queued" || status === "waiting")
      return { ...TASK_STATUS.waiting, label: msg("Not started") };
    if (status === "awaiting_approval")
      return { ...TASK_STATUS.awaiting_approval, label: msg("Never signed off") };
  }
  return TASK_STATUS[status];
}

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
}

/** Ticks only while the work is open. */
export function TaskClock({ startedAt, endedAt }: { startedAt: string; endedAt: string | null }) {
  return endedAt === null ? (
    <RunningClock startedAt={startedAt} />
  ) : (
    clock(Date.parse(endedAt) - Date.parse(startedAt))
  );
}

function RunningClock({ startedAt }: { startedAt: string }) {
  return clock(useNowSecond() - Date.parse(startedAt));
}
