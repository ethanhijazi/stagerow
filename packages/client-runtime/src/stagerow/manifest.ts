import type {
  StagerowManifest,
  StagerowManifestEntry,
  StagerowPlan,
  StagerowTask,
} from "@t3tools/contracts/stagerow";
import { STAGEROW_DIRECTORY, StagerowTaskReport } from "@t3tools/contracts/stagerow";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { findJsonBlock, stringList } from "./plan.ts";

const decodeReport = Schema.decodeUnknownOption(StagerowTaskReport);

/** The report at the end of an agent's last message, or null when there is none to read. */
export function parseTaskReport(text: string): StagerowTaskReport | null {
  const block = findJsonBlock(
    text,
    "stagerow-report",
    (value) => typeof value.summary === "string" && Array.isArray(value.files),
  );
  if (block === null || "error" in block) return null;
  const raw = block.value;
  return Option.getOrNull(
    decodeReport({
      ...raw,
      files: stringList(raw.files),
      assets: stringList(raw.assets),
      decisions: stringList(raw.decisions),
      interfaces: (Array.isArray(raw.interfaces) ? raw.interfaces : []).map((item: unknown) =>
        typeof item === "string" ? { name: item } : item,
      ),
    }),
  );
}

/** Workspace-relative with forward slashes, or null for Stagerow's own files and paths outside. */
export function workspacePath(path: string, workspaceRoot: string): string | null {
  const slashed = path.trim().replaceAll("\\", "/");
  const root = workspaceRoot.replaceAll("\\", "/").replace(/\/+$/, "");
  const inside = slashed.startsWith(`${root}/`) ? slashed.slice(root.length + 1) : slashed;
  const relative = inside.replace(/^(\.\/)+/, "");
  if (relative === "" || /^(\/|[a-zA-Z]:|~)/.test(relative)) return null;
  if (relative.split("/").includes("..")) return null;
  if (relative === STAGEROW_DIRECTORY || relative.startsWith(`${STAGEROW_DIRECTORY}/`)) return null;
  return relative;
}

export const workspacePaths = (paths: ReadonlyArray<string>, workspaceRoot: string) => [
  ...new Set(paths.flatMap((path) => workspacePath(path, workspaceRoot) ?? [])),
];

const FALLBACK_SUMMARY_LENGTH = 1_200;

export function manifestEntry(input: {
  readonly task: StagerowTask;
  readonly report: StagerowTaskReport | null;
  readonly lastMessage: string;
  readonly files: ReadonlyArray<string>;
  readonly gated: boolean;
  readonly now: string;
}): StagerowManifestEntry {
  const { task, report } = input;
  return {
    taskId: task.id,
    title: task.title,
    department: task.department,
    status: input.gated ? "awaiting_approval" : "done",
    summary: report?.summary || input.lastMessage.trim().slice(0, FALLBACK_SUMMARY_LENGTH),
    files: input.files,
    assets: report?.assets ?? [],
    interfaces: report?.interfaces ?? [],
    decisions: report?.decisions ?? [],
    reported: report !== null,
    completedAt: input.now,
  };
}

/** A new run forgets what its own tasks produced before and keeps what earlier plans did. */
export const manifestForRun = (
  previous: StagerowManifest | null,
  plan: StagerowPlan,
  now: string,
): StagerowManifest => ({
  version: 1,
  project: plan.title,
  summary: plan.summary,
  updatedAt: now,
  tasks: (previous?.tasks ?? []).filter(
    (entry) => !plan.tasks.some((task) => task.id === entry.taskId),
  ),
});

export const putManifestEntry =
  (entry: StagerowManifestEntry) =>
  (manifest: StagerowManifest): StagerowManifest => ({
    ...manifest,
    updatedAt: entry.completedAt,
    tasks: [...manifest.tasks.filter((other) => other.taskId !== entry.taskId), entry],
  });

export const approveManifestEntry =
  (taskId: string, now: string) =>
  (manifest: StagerowManifest): StagerowManifest =>
    manifest.tasks.some((entry) => entry.taskId === taskId && entry.status !== "done")
      ? {
          ...manifest,
          updatedAt: now,
          tasks: manifest.tasks.map((entry) =>
            entry.taskId === taskId ? { ...entry, status: "done" } : entry,
          ),
        }
      : manifest;
