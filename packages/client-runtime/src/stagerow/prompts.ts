/* oxlint-disable t3code/no-untranslated-copy -- agent prompts stay English */
import type { StagerowManifest, StagerowPlan, StagerowTask } from "@t3tools/contracts/stagerow";
import {
  STAGEROW_DIRECTORY,
  STAGEROW_MANIFEST_PATH,
  STAGEROW_MAX_TASKS,
  STAGEROW_NOTES_DIRECTORY,
  STAGEROW_SHARED_NOTES_PATH,
} from "@t3tools/contracts/stagerow";

const bullets = (items: ReadonlyArray<string>) => items.map((item) => `- ${item}`).join("\n");

const HANDS_OFF = `do not edit anything in \`${STAGEROW_DIRECTORY}/\`, and do not open \`${STAGEROW_NOTES_DIRECTORY}/\`, which is private to the user`;

const NOTES_RULE = `- The user can pin notes for you on the board at any time. Stagerow writes them to \`${STAGEROW_SHARED_NOTES_PATH}\`: read it, if it exists, before every plan you send. Notes under \`${STAGEROW_NOTES_DIRECTORY}/\` are private to the user, so do not open that folder.`;

/** Kept as one list item each, whatever a note's own lines look like. */
const noteBullets = (notes: ReadonlyArray<string>) =>
  bullets(notes.map((note) => note.trim().replace(/\n/g, "\n  ")));

const NOTES_MEANING =
  "The user pinned these for the orchestrator. They are background, not requests: where one disagrees with what the user asks for, the request wins, and a newer note wins over an older one.";

/** Characters. Beyond it the oldest notes stay in their file. */
const MAX_NOTES = 12_000;

function notesSection(notes: ReadonlyArray<string>): string {
  if (notes.length === 0) return "";
  const kept: string[] = [];
  let room = MAX_NOTES;
  for (const note of [...notes].reverse()) {
    room -= note.length;
    if (room < 0) break;
    kept.unshift(note);
  }
  const left = notes.length - kept.length;
  return `
# Notes from the user

${NOTES_MEANING}

${noteBullets(kept)}${left === 0 ? "" : `\n- …and ${left} older, in \`${STAGEROW_SHARED_NOTES_PATH}\``}
`;
}

/** What `STAGEROW_SHARED_NOTES_PATH` holds, oldest note first. */
export const sharedNotesFile = (notes: ReadonlyArray<string>): string =>
  `# Notes from the user

${notes.length === 0 ? "The user shares none right now." : `${NOTES_MEANING}\n\n${noteBullets(notes)}`}
`;

const PLANNING_RULES = `- Agents never see this conversation or each other's. Each description must stand alone: the goal, constraints, style, file locations and naming, and what "done" means.
- Tasks with no dependency between them run at the same time in the same folder. Give each its own directory and never let two of them own the same file.
- Add a dependency only when a task needs another's output. Dependencies must not form a loop. Finish with an integration task when separate parts must come together.
- Set \`approvalGate\` to true only where a person should review the result before dependent work builds on it.`;

const PLAN_FORMAT = `When the plan is ready, summarize it in a few sentences and end with one fenced block tagged \`stagerow-plan\` holding JSON of exactly this shape:

\`\`\`stagerow-plan
{
  "title": "Project name",
  "summary": "One or two sentences on what is being built.",
  "tasks": [
    {
      "id": "short-kebab-case-id",
      "title": "Task title",
      "department": "3D Modeling",
      "description": "A complete, standalone brief for the agent.",
      "deliverables": ["assets/models/player.glb"],
      "dependsOn": [],
      "approvalGate": false,
      "recommendedTools": ["Blender MCP"]
    }
  ]
}
\`\`\`

The board is drawn from that block. Whenever the plan changes, send the whole block again and keep the ids of tasks that stay.`;

/** The brief comes first so the planning chat opens on the user's words. */
export function orchestratorPrompt(brief: string, notes: ReadonlyArray<string>): string {
  return `${brief.trim()}

---

You are the Orchestrator of a Stagerow studio. Plan the project above as a set of tasks that separate AI agents will carry out, each in its own conversation, all in this same workspace. Plan only: do not create, edit or delete files. Look through the workspace first when it already has work in it, and read \`${STAGEROW_MANIFEST_PATH}\` if it exists, which records what earlier agents made.

How to plan:
- Give each discipline its own task (for a game: 3D modeling, SFX, VFX, backend, UI frontend, world creation, integration). Use between 3 and 12 tasks unless the project calls for more, and never more than ${STAGEROW_MAX_TASKS}.
${PLANNING_RULES}
${NOTES_RULE}
- If the brief leaves out something that would change the plan, ask at most three short questions first. Otherwise choose sensibly and say what you assumed.

${PLAN_FORMAT}
${notesSection(notes)}`;
}

/** For the fresh orchestrator of every version after the first. The user's words come first here too. */
export function nextVersionPrompt(input: {
  readonly request: string;
  readonly version: number;
  /** What `projectHistory` says of the versions before. */
  readonly history: string;
  /** What the user shared with the orchestrator on the board, oldest first. */
  readonly notes: ReadonlyArray<string>;
}): string {
  const { version } = input;
  return `${input.request.trim()}

---

You are the Orchestrator of a Stagerow studio. This project already exists: a team of AI agents built what is in this workspace, and the user has just asked for the above. That request is Version ${version}. Plan it as a set of tasks that separate AI agents will carry out, each in its own conversation, all in this same workspace. Plan only: do not create, edit or delete files.

Look at the project's real files before you plan. The record at the end says what earlier agents reported, and the user or an agent may have changed things since. Where the two differ, the files are right. For more than the record says, read \`${STAGEROW_MANIFEST_PATH}\` and the earlier versions in full under \`${STAGEROW_DIRECTORY}/versions/\`.

How to plan:
- Plan only what Version ${version} adds or changes. Never plan finished work again, and leave alone what the request does not touch.
- Use as few tasks as the change needs. One is fine for a small change. Never use more than ${STAGEROW_MAX_TASKS}.
- Say in each description which existing files the task builds on, what must keep working, and which interfaces and decisions from the record it has to respect. Agents do not know what earlier versions were for.
- Work listed as failed or unfinished is not part of this version unless the request needs it. When you leave some out, tell the user in a sentence.
${PLANNING_RULES}
${NOTES_RULE}
- Give new tasks ids that no task in the record has. Keep the project's own name as the plan's title, and say in its summary what Version ${version} changes.
- If the request leaves out something that would change the plan, ask at most three short questions first. Otherwise choose sensibly and say what you assumed.

${PLAN_FORMAT}
${notesSection(input.notes)}
# Record of the project so far

${input.history}`;
}

export function planFixPrompt(issues: ReadonlyArray<string>): string {
  return `Stagerow could not use that plan:
${issues.map((issue) => `- ${issue}`).join("\n")}

Fix it and send the whole \`stagerow-plan\` block again.`;
}

const REPORT_INSTRUCTIONS = `When you finish, end your last message with one fenced block tagged \`stagerow-report\`. Later agents see only this report, not your conversation, so name exact paths, asset names and signatures:

\`\`\`stagerow-report
{
  "status": "completed",
  "summary": "What you built and how to use it.",
  "files": ["path/relative/to/workspace"],
  "assets": ["Name of each asset others will reference"],
  "interfaces": [{ "name": "PlayerService.spawn(userId)", "description": "What it does, its inputs and outputs." }],
  "decisions": ["Choices later work must respect"]
}
\`\`\`

If you cannot finish, use "status": "blocked" and say in "summary" what is missing.`;

const PROMPT_FILES_PER_TASK = 60;
const EARLIER_FILES_PER_TASK = 12;
const EARLIER_SUMMARY_LENGTH = 300;
const MAX_EARLIER_TASKS = 40;

/**
 * The manifest as agents read it. Long file lists are cut so one task cannot fill the prompt, and
 * what earlier plans made is kept short so a project's age cannot either.
 */
function manifestForPrompt(manifest: StagerowManifest, plan: StagerowPlan): string {
  const isEarlier = ({ taskId }: { readonly taskId: string }) =>
    !plan.tasks.some((task) => task.id === taskId);
  const earlier = manifest.tasks.filter(isEarlier);
  const forgotten = new Set(earlier.slice(0, -MAX_EARLIER_TASKS));
  return JSON.stringify(
    {
      project: manifest.project,
      summary: manifest.summary,
      ...(forgotten.size === 0
        ? {}
        : { note: `${forgotten.size} older tasks are only in ${STAGEROW_MANIFEST_PATH}` }),
      tasks: manifest.tasks
        .filter((entry) => !forgotten.has(entry))
        .map(({ files, reported: _reported, ...entry }) => {
          const old = isEarlier(entry);
          const limit = old ? EARLIER_FILES_PER_TASK : PROMPT_FILES_PER_TASK;
          return {
            ...entry,
            ...(old
              ? { earlierVersion: true, summary: entry.summary.slice(0, EARLIER_SUMMARY_LENGTH) }
              : {}),
            files:
              files.length <= limit
                ? files
                : [
                    ...files.slice(0, limit),
                    `…and ${files.length - limit} more, listed in ${STAGEROW_MANIFEST_PATH}`,
                  ],
          };
        }),
    },
    null,
    2,
  );
}

export function taskPrompt(
  plan: StagerowPlan,
  task: StagerowTask,
  manifest: StagerowManifest,
): string {
  const titleOf = (id: string) => plan.tasks.find((other) => other.id === id)?.title ?? id;
  // Any task with no dependency path to this one can be writing in the folder at the same time.
  const others = plan.tasks.filter((other) => other.id !== task.id);
  const buildsOnEarlier = manifest.tasks.some(
    ({ taskId }) => !plan.tasks.some((other) => other.id === taskId),
  );
  return [
    `You are the ${task.department} agent on "${plan.title}". ${plan.summary}`.trim(),
    `# Your task: ${task.title}\n\n${task.description}`,
    task.deliverables.length === 0 ? null : `## Deliverables\n\n${bullets(task.deliverables)}`,
    task.recommendedTools === undefined
      ? null
      : `## Suggested tools\n\nUse these if they are available to you. If one is not, find another way and say so in your report.\n\n${bullets(task.recommendedTools)}`,
    task.dependsOn.length === 0
      ? null
      : `## Builds on\n\n${bullets(task.dependsOn.map((id) => `${titleOf(id)} (\`${id}\`)`))}`,
    others.length === 0
      ? null
      : `## The rest of the team\n\nOther agents may be working in this folder right now. Stay within your own task and leave their files alone unless your task is to combine them.\n\n${bullets(others.map((other) => `${other.department}: ${other.title}`))}`,
    `## Project manifest\n\nWhat finished tasks produced. Trust it for paths, names and interfaces. Stagerow keeps \`${STAGEROW_MANIFEST_PATH}\` up to date, so ${HANDS_OFF}.${buildsOnEarlier ? " Tasks marked `earlierVersion` were done before this plan and their files may have changed since, so check those before you build on them." : ""}\n\n\`\`\`json\n${manifestForPrompt(manifest, plan)}\n\`\`\``,
    `## Reporting back\n\n${REPORT_INSTRUCTIONS}`,
  ]
    .filter((section) => section !== null)
    .join("\n\n");
}

/** For an agent of its own: no task owns the build. */
export function buildFixPrompt(output: string): string {
  return `A team of agents built the app in this workspace. Testing it with Xcode failed with:

\`\`\`
${output}
\`\`\`

Find the cause and fix it. Read \`${STAGEROW_MANIFEST_PATH}\` if it exists, which records what the team made, and ${HANDS_OFF}. Change only what the fix needs. If Xcode is available, build the app again with \`xcodebuild\` to check the fix. Finish by saying what was wrong in plain English.`;
}

/** For a web project with no page that opens as a plain file, which is what the Test view shows. */
export const openablePagePrompt = `A team of agents built the web project in this workspace. The project lead does not write code and wants to try it, but no page in it opens by itself: each needs a build step or a running web server first.

Make a version that opens from plain files:

- There must be an \`index.html\`, at the top of the project or in \`dist/\`, that works when its folder is served as static files from any address.
- Load scripts, styles, images and fonts from that folder with relative addresses such as \`./app.js\`, never \`/app.js\`. With Vite, that is \`base: "./"\` and a build.
- If it needs a server for its data, let the page run on sample data and say so on the page.
- Page addresses must not depend on the server, so use hash routing if there is a router.

Keep the project's own way of running working. Read \`${STAGEROW_MANIFEST_PATH}\` if it exists, which records what the team made, and ${HANDS_OFF}. Check the page in a browser if you have one. Do not leave a server running. Finish by saying in plain English what works and what does not.`;

export function changeRequestPrompt(feedback: string): string {
  return `The project lead reviewed your work and wants changes before it is approved:

${feedback.trim()}

Make the changes, then end with a complete, updated \`stagerow-report\` block covering all of your work on this task.`;
}
