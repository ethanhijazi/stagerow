/* oxlint-disable t3code/no-untranslated-copy -- plan problems go back to the orchestrator as written */
import type { StagerowTaskId } from "@t3tools/contracts/stagerow";
import { StagerowPlan } from "@t3tools/contracts/stagerow";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

export type PlanParseResult =
  | { readonly kind: "none" }
  | { readonly kind: "invalid"; readonly issues: ReadonlyArray<string> }
  | { readonly kind: "plan"; readonly plan: StagerowPlan };

const decodePlan = Schema.decodeUnknownResult(StagerowPlan);

type Json = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Fenced blocks in order, with the language each was tagged with. */
function fencedBlocks(text: string) {
  return [...text.matchAll(/^[ \t]*```([^\s`]*)[^\n]*\n([\s\S]*?)\n[ \t]*```[ \t]*$/gm)].map(
    (match) => ({ language: (match[1] ?? "").toLowerCase(), body: match[2] ?? "" }),
  );
}

/**
 * The last block tagged `language`, else the last JSON or untagged one `accepts` recognizes:
 * models drop custom fence names more often than they get the JSON wrong.
 */
export function findJsonBlock(
  text: string,
  language: string,
  accepts: (value: Json) => boolean,
): { readonly value: Json } | { readonly error: string } | null {
  const blocks = [...fencedBlocks(text)].reverse();
  const tagged = blocks.find((block) => block.language === language);
  if (tagged !== undefined) {
    try {
      const value: unknown = JSON.parse(tagged.body);
      return isRecord(value) ? { value } : { error: "The block is not a JSON object." };
    } catch (error) {
      return { error: `The block is not valid JSON: ${String(error)}` };
    }
  }
  for (const block of blocks) {
    if (block.language !== "json" && block.language !== "") continue;
    try {
      const value: unknown = JSON.parse(block.body);
      if (isRecord(value) && accepts(value)) return { value };
    } catch {
      // Some other snippet.
    }
  }
  return null;
}

function slugTaskId(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 64)
    .replace(/^-+|-+$/g, "");
}

export const stringList = (value: unknown): ReadonlyArray<string> =>
  (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).flatMap(
    (item: unknown) => {
      const text = isRecord(item) ? (item.name ?? item.path) : item;
      return typeof text === "string" && text.trim() !== "" ? [text.trim()] : [];
    },
  );

/** Forgives key style, id case and dependencies written as titles. Real mistakes stay in. */
function normalizePlan(raw: Json): unknown {
  const source = isRecord(raw.plan) ? raw.plan : raw;
  if (!Array.isArray(source.tasks)) return source;
  const idByName = new Map<string, string>();
  const tasks = source.tasks.map((task: unknown) => {
    if (!isRecord(task)) return task;
    const id = slugTaskId(String(task.id ?? task.title ?? ""));
    return { task, id };
  });
  // Ids first, so a title never takes a name that another task has as its id.
  for (const entry of tasks) {
    if (isRecord(entry) && typeof entry.id === "string") idByName.set(entry.id, entry.id);
  }
  for (const entry of tasks) {
    if (!isRecord(entry) || !isRecord(entry.task) || typeof entry.id !== "string") continue;
    const title = slugTaskId(String(entry.task.title ?? ""));
    if (!idByName.has(title)) idByName.set(title, entry.id);
  }
  return {
    title: source.title,
    summary: typeof source.summary === "string" ? source.summary : "",
    tasks: tasks.map((entry) => {
      if (!isRecord(entry) || !isRecord(entry.task)) return entry;
      const { task, id } = entry;
      const tools = stringList(task.recommendedTools ?? task.recommended_tools);
      return {
        id,
        title: task.title,
        department: task.department ?? task.title,
        description: task.description,
        deliverables: stringList(task.deliverables),
        dependsOn: [
          ...new Set(
            stringList(task.dependsOn ?? task.depends_on ?? task.dependencies).map((name) => {
              const slug = slugTaskId(name);
              return idByName.get(slug) ?? slug;
            }),
          ),
        ],
        approvalGate: (task.approvalGate ?? task.approval_gate) === true,
        ...(tools.length === 0 ? {} : { recommendedTools: tools }),
      };
    }),
  };
}

/** What stops the plan from running as a dependency graph. */
function planGraphIssues(plan: StagerowPlan): ReadonlyArray<string> {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const task of plan.tasks) {
    if (ids.has(task.id)) issues.push(`Two tasks share the id "${task.id}".`);
    ids.add(task.id);
  }
  for (const task of plan.tasks) {
    for (const dependency of task.dependsOn) {
      if (!ids.has(dependency))
        issues.push(`"${task.id}" depends on "${dependency}", which is not in the plan.`);
    }
  }
  if (issues.length > 0) return issues;
  const cycle = findCycle(plan);
  return cycle === null ? [] : [`These tasks wait on each other: ${cycle.join(" → ")}.`];
}

function findCycle(plan: StagerowPlan): ReadonlyArray<string> | null {
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  const finished = new Set<StagerowTaskId>();
  const path: StagerowTaskId[] = [];
  const visit = (id: StagerowTaskId): ReadonlyArray<string> | null => {
    if (finished.has(id)) return null;
    const start = path.indexOf(id);
    if (start !== -1) return [...path.slice(start), id];
    path.push(id);
    for (const dependency of byId.get(id)?.dependsOn ?? []) {
      const cycle = visit(dependency);
      if (cycle !== null) return cycle;
    }
    path.pop();
    finished.add(id);
    return null;
  };
  for (const task of plan.tasks) {
    const cycle = visit(task.id);
    if (cycle !== null) return cycle;
  }
  return null;
}

/** Reads the plan out of an orchestrator reply. */
export function parsePlan(text: string): PlanParseResult {
  const block = findJsonBlock(
    text,
    "stagerow-plan",
    (value) =>
      Array.isArray(value.tasks) || (isRecord(value.plan) && Array.isArray(value.plan.tasks)),
  );
  if (block === null) return { kind: "none" };
  if ("error" in block) return { kind: "invalid", issues: [block.error] };
  const decoded = decodePlan(normalizePlan(block.value));
  if (Result.isFailure(decoded))
    return { kind: "invalid", issues: [String(decoded.failure.message)] };
  const issues = planGraphIssues(decoded.success);
  return issues.length > 0 ? { kind: "invalid", issues } : { kind: "plan", plan: decoded.success };
}
