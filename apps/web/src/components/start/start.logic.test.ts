import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { expect, it } from "vite-plus/test";

import { homeRelativePath, recentProjects } from "./start.logic";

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
