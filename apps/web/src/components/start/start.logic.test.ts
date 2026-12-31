import { EMPTY_BOARD } from "@t3tools/client-runtime/stagerow/engine";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { expect, it } from "vite-plus/test";

import { homeRelativePath, projectProgress, recentProjects } from "./start.logic";

it("lists projects by last use, without archived and scratch ones or archived chats", () => {
  const project = (id: string, updatedAt: string, more = {}) =>
    ({
      environmentId: "laptop",
      id,
      title: id,
      updatedAt,
      ...more,
    }) as unknown as EnvironmentProject;
  const thread = (projectId: string, at: string, archivedAt: string | null = null) =>
    ({
      environmentId: "laptop",
      projectId,
      createdAt: at,
      updatedAt: at,
      latestUserMessageAt: at,
      archivedAt,
    }) as unknown as EnvironmentThreadShell;

  const recents = recentProjects(
    [
      project("old", "2026-01-01T00:00:00.000Z"),
      project("chatted", "2026-01-01T00:00:00.000Z"),
      project("new", "2026-01-03T00:00:00.000Z"),
      project("archived", "2026-01-09T00:00:00.000Z", { archivedAt: "2026-01-09T00:00:00.000Z" }),
      project("scratch", "2026-01-09T00:00:00.000Z", { isScratch: true }),
    ],
    [
      thread("chatted", "2026-01-04T00:00:00.000Z"),
      thread("old", "2026-01-08T00:00:00.000Z", "2026-01-08T00:00:00.000Z"),
    ],
    3,
  );
  expect(recents.map(({ project: { id }, usedAt }) => [id, usedAt.slice(0, 10)])).toEqual([
    ["chatted", "2026-01-04"],
    ["new", "2026-01-03"],
    ["old", "2026-01-01"],
  ]);
});

it.each([
  ["/home/ana/code/app", "~/code/app"],
  ["/Users/ana", "~"],
  ["C:\\Users\\ana\\app", "~\\app"],
  ["/srv/home/ana", "/srv/home/ana"],
])("shortens %s to %s", (path, shown) => {
  expect(homeRelativePath(path)).toBe(shown);
});

it("points at the step a project goes on with", () => {
  const model = { instanceId: "codex", model: "gpt" };
  const board = (more: object) =>
    ({
      ...EMPTY_BOARD,
      plan: {
        title: "Game",
        summary: "",
        tasks: [
          { id: "art", dependsOn: [] },
          { id: "code", dependsOn: ["art"] },
        ],
      },
      assignments: { art: model, code: model },
      ...more,
    }) as unknown as StagerowBoard;
  const run = (status: string, art: string, code?: string) => ({
    run: {
      status,
      tasks: { art: { state: art }, ...(code === undefined ? {} : { code: { state: code } }) },
    },
  });
  const read = (value: StagerowBoard | null) => {
    const { stage, state, done, total } = projectProgress(value);
    return `${stage} ${state} ${done}/${total}`;
  };
  expect(read(null)).toBe("plan unplanned 0/0");
  expect(read(board({ plan: null, orchestrator: { threadId: "t" } }))).toBe("plan planning 0/0");
  expect(read(board({ assignments: { art: model } }))).toBe("staff unstaffed 0/2");
  expect(read(board({}))).toBe("run ready 0/2");
  expect(read(board(run("running", "done", "running")))).toBe("run running 1/2");
  expect(read(board(run("paused", "done")))).toBe("run paused 1/2");
  expect(read(board(run("running", "awaiting_approval")))).toBe("run approval 0/2");
  expect(read(board(run("running", "failed")))).toBe("run failed 0/2");
  expect(read(board(run("completed", "done", "done")))).toBe("test done 2/2");
});
