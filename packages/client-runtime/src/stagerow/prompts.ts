/* oxlint-disable t3code/no-untranslated-copy -- agent prompts stay English */
import type { StagerowManifest, StagerowPlan, StagerowTask } from "@t3tools/contracts/stagerow";
import { STAGEROW_MANIFEST_PATH, STAGEROW_MAX_TASKS } from "@t3tools/contracts/stagerow";

/** The brief comes first so the planning chat opens on the user's words. */
export function orchestratorPrompt(brief: string): string {
  return `${brief.trim()}

---

You are the Orchestrator of a Stagerow studio. Plan the project above as a set of tasks that separate AI agents will carry out, each in its own conversation, all in this same workspace. Plan only: do not create, edit or delete files. Look through the workspace first when it already has work in it, and read \`${STAGEROW_MANIFEST_PATH}\` if it exists, which records what earlier agents made.

How to plan:
- Give each discipline its own task (for a game: 3D modeling, SFX, VFX, backend, UI frontend, world creation, integration). Use between 3 and 12 tasks unless the project calls for more, and never more than ${STAGEROW_MAX_TASKS}.
- Agents never see this conversation or each other's. Each description must stand alone: the goal, constraints, style, file locations and naming, and what "done" means.
- Tasks with no dependency between them run at the same time in the same folder. Give each its own directory and never let two of them own the same file.
- Add a dependency only when a task needs another's output. Dependencies must not form a loop. Finish with an integration task when separate parts must come together.
- Set \`approvalGate\` to true only where a person should review the result before dependent work builds on it.
- If the brief leaves out something that would change the plan, ask at most three short questions first. Otherwise choose sensibly and say what you assumed.

When the plan is ready, summarize it in a few sentences and end with one fenced block tagged \`stagerow-plan\` holding JSON of exactly this shape:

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

/** The manifest as agents read it, with long file lists cut so one task cannot fill the prompt. */
function manifestForPrompt(manifest: StagerowManifest): string {
  return JSON.stringify(
    {
      project: manifest.project,
      summary: manifest.summary,
      tasks: manifest.tasks.map(({ files, reported: _reported, ...entry }) => ({
        ...entry,
        files:
          files.length <= PROMPT_FILES_PER_TASK
            ? files
            : [
                ...files.slice(0, PROMPT_FILES_PER_TASK),
                `…and ${files.length - PROMPT_FILES_PER_TASK} more, listed in ${STAGEROW_MANIFEST_PATH}`,
              ],
      })),
    },
    null,
    2,
  );
}

const bullets = (items: ReadonlyArray<string>) => items.map((item) => `- ${item}`).join("\n");

export function taskPrompt(
  plan: StagerowPlan,
  task: StagerowTask,
  manifest: StagerowManifest,
): string {
  const titleOf = (id: string) => plan.tasks.find((other) => other.id === id)?.title ?? id;
  // Any task with no dependency path to this one can be writing in the folder at the same time.
  const others = plan.tasks.filter((other) => other.id !== task.id);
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
    `## Project manifest\n\nWhat finished tasks produced. Trust it for paths, names and interfaces. Stagerow keeps \`${STAGEROW_MANIFEST_PATH}\` up to date, so do not edit anything in \`.stagerow/\`.\n\n\`\`\`json\n${manifestForPrompt(manifest)}\n\`\`\``,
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

Find the cause and fix it. Read \`${STAGEROW_MANIFEST_PATH}\` if it exists, which records what the team made, and do not edit anything in \`.stagerow/\`. Change only what the fix needs. If Xcode is available, build the app again with \`xcodebuild\` to check the fix. Finish by saying what was wrong in plain English.`;
}

/** For a web project with no page that opens as a plain file, which is what the Test view shows. */
export const openablePagePrompt = `A team of agents built the web project in this workspace. The project lead does not write code and wants to try it, but no page in it opens by itself: each needs a build step or a running web server first.

Make a version that opens from plain files:

- There must be an \`index.html\`, at the top of the project or in \`dist/\`, that works when its folder is served as static files from any address.
- Load scripts, styles, images and fonts from that folder with relative addresses such as \`./app.js\`, never \`/app.js\`. With Vite, that is \`base: "./"\` and a build.
- If it needs a server for its data, let the page run on sample data and say so on the page.
- Page addresses must not depend on the server, so use hash routing if there is a router.

Keep the project's own way of running working. Read \`${STAGEROW_MANIFEST_PATH}\` if it exists, which records what the team made, and do not edit anything in \`.stagerow/\`. Check the page in a browser if you have one. Do not leave a server running. Finish by saying in plain English what works and what does not.`;

export function changeRequestPrompt(feedback: string): string {
  return `The project lead reviewed your work and wants changes before it is approved:

${feedback.trim()}

Make the changes, then end with a complete, updated \`stagerow-report\` block covering all of your work on this task.`;
}
