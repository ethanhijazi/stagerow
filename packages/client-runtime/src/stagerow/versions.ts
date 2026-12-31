import {
  StagerowVersionRecord,
  type StagerowTask,
  type StagerowVersion,
  stagerowVersionPath,
} from "@t3tools/contracts/stagerow";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { isRunOpen, taskRunOf, taskStatus } from "./engine.ts";

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(StagerowVersionRecord));

/** A finished version from its file, or null when the file cannot be read. */
export const parseVersionRecord = (contents: string): StagerowVersionRecord | null =>
  Option.getOrNull(decodeRecord(contents));

export interface PastVersion {
  readonly version: StagerowVersion;
  /** Null when its file is gone or damaged. */
  readonly record: StagerowVersionRecord | null;
}

interface Detail {
  readonly text: number;
  readonly files: number;
  /** Interfaces and decisions, over the whole version. */
  readonly rules: number;
}

const LAST_VERSION_DETAIL: ReadonlyArray<Detail> = [
  { text: 700, files: 30, rules: 60 },
  { text: 350, files: 12, rules: 40 },
  { text: 140, files: 5, rules: 20 },
];
const LAST_VERSION_MAX = 20_000;
const EARLIER_VERSION_DETAIL: Detail = { text: 140, files: 5, rules: 12 };
const EARLIER_VERSIONS_MAX = 12_000;

const clip = (text: string, length: number) => {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length <= length ? line : `${line.slice(0, length).trimEnd()}…`;
};

const some = (items: ReadonlyArray<string>, limit: number) => [
  ...items.slice(0, limit),
  ...(items.length > limit ? [`…and ${items.length - limit} more`] : []),
];

const versionTitle = ({ number, name }: StagerowVersion) =>
  name === null ? `Version ${number}` : `Version ${number}, "${name}"`;

function describeVersion(version: StagerowVersion, record: StagerowVersionRecord, detail: Detail) {
  const { board, manifest } = record;
  const tasks = board.plan?.tasks ?? [];
  const entryOf = (task: StagerowTask) =>
    manifest?.tasks.find((entry) => entry.taskId === task.id) ?? null;
  /** Null for work that came out as it should. */
  const problem = (task: StagerowTask) => {
    const run = taskRunOf(board, task.id);
    if (run === null) return board.run === null && entryOf(task) !== null ? null : "never started";
    if (run.state === "failed")
      return `failed${run.error ? `: ${clip(run.error, detail.text)}` : ""}`;
    if (run.state === "awaiting_approval") return "finished, but the user never approved it";
    return taskStatus(board, task) === "done" ? null : "not finished";
  };
  const made = tasks.flatMap((task) => {
    const entry = entryOf(task);
    if (entry === null) return [];
    const files = some(entry.files, detail.files).join(", ");
    return [
      `- ${entry.title} (\`${task.id}\`): ${clip(entry.summary, detail.text) || "no summary"}${files === "" ? "" : `\n  Files: ${files}`}`,
    ];
  });
  const unfinished = tasks.flatMap((task) => {
    const what = problem(task);
    return what === null ? [] : [`- ${task.title} (\`${task.id}\`): ${what}`];
  });
  const entries = tasks.flatMap((task) => entryOf(task) ?? []);
  const interfaces = entries.flatMap((entry) =>
    entry.interfaces.map(
      ({ name, description }) =>
        `- \`${name}\`${description === "" ? "" : `: ${clip(description, detail.text)}`}`,
    ),
  );
  const decisions = entries.flatMap((entry) =>
    entry.decisions.map((decision) => `- ${clip(decision, detail.text)}`),
  );
  const section = (title: string, lines: ReadonlyArray<string>) =>
    lines.length === 0 ? [] : [`${title}:\n${lines.join("\n")}`];
  return [
    `## ${versionTitle(version)}`,
    // Version 1 of an older project never kept the user's words, only the plan made of them.
    ...(version.request === null
      ? []
      : [`The user asked for: ${clip(version.request, detail.text * 2)}`]),
    ...(board.plan === null
      ? []
      : [`Plan: ${board.plan.title}. ${clip(board.plan.summary, detail.text)}`.trim()]),
    ...(isRunOpen(board) ? ["The user moved on before every task was finished."] : []),
    ...section("What was built", made),
    ...section("Failed or unfinished", unfinished),
    ...section("Interfaces", some(interfaces, detail.rules)),
    ...section("Decisions to respect", some(decisions, detail.rules)),
  ].join("\n\n");
}

/**
 * What a fresh orchestrator needs to know of the versions before: the last one closely, older ones
 * briefly, and where the full records are. Bounded, so a long project still fits a prompt.
 */
export function projectHistory(past: ReadonlyArray<PastVersion>): string {
  const last = past.at(-1);
  const missing = ({ version }: PastVersion) =>
    `## ${versionTitle(version)}\n\nIts record can't be read, so go by the files.`;
  const describe = (item: PastVersion, detail: Detail) =>
    item.record === null ? missing(item) : describeVersion(item.version, item.record, detail);
  const parts: string[] = [];
  let room = EARLIER_VERSIONS_MAX;
  const dropped: PastVersion[] = [];
  for (const item of past.slice(0, -1).reverse()) {
    const text = describe(item, EARLIER_VERSION_DETAIL);
    if (dropped.length > 0 || text.length > room) dropped.unshift(item);
    else {
      room -= text.length;
      parts.unshift(text);
    }
  }
  if (dropped.length > 0)
    parts.unshift(
      `Left out here: ${dropped.map(({ version }) => `${versionTitle(version)} (\`${stagerowVersionPath(version.number)}\`)`).join(", ")}.`,
    );
  if (last !== undefined) {
    const levels = LAST_VERSION_DETAIL.map((detail) => describe(last, detail));
    parts.push(
      levels.find((text) => text.length <= LAST_VERSION_MAX) ??
        `${(levels.at(-1) ?? "").slice(0, LAST_VERSION_MAX)}…`,
    );
  }
  return parts.join("\n\n");
}
