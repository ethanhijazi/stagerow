import { EMPTY_BOARD } from "@t3tools/client-runtime/stagerow/engine";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectReadFileInput, ProjectWriteFileInput } from "@t3tools/contracts/project";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { STAGEROW_BOARD_PATH, StagerowBoard } from "@t3tools/contracts/stagerow";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import * as primaryAuth from "~/environments/primary/auth";
import { useSearchQueryHistoryStore } from "~/searchQueryHistoryStore";
import {
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const encodeBoard = Schema.encodeSync(StagerowBoard);
const first = threadWithHistory("search-first", 1);
const second = threadWithHistory("search-second", 1);
const storageKey = "t3code:thread-search-history:v1";

// Mounts the whole app on the second thread with `history` as the saved recent searches.
// Each test mounts its own app: one long flow overran the per-test timeout on slow CI runners.
async function openSearchApp(
  history: ReadonlyArray<string> = [],
  options?: Parameters<typeof installFakeEnvironment>[1],
) {
  await using stack = new AsyncDisposableStack();
  const searchHistory = useSearchQueryHistoryStore.getState();
  searchHistory.clear();
  for (const query of history) searchHistory.remember(query);
  stack.use(installFakeEnvironment([first, second], options));
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await page.viewport(1400, 900);
  const screen = stack.use(await openApp(`/${ENVIRONMENT_ID}/${second.id}`));
  await vi.waitFor(() => {
    expect(screen.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  return {
    app: stack.move(),
    router: screen.router,
    search: screen.getByRole("combobox", { name: "Search threads" }),
    results: screen.getByRole("listbox", { name: "Thread search results" }),
    recent: screen.getByRole("listbox", { name: "Recent searches" }),
    clearHistory: screen.getByRole("button", { name: "Clear search history" }),
    clearSearch: screen.getByRole("button", { name: "Clear thread search" }),
  };
}

it("keeps the search query and results after opening a result", async () => {
  const { app, router, search, results } = await openSearchApp();
  await using _app = app;
  await userEvent.fill(search, "search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);

  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  await expect.element(search).toHaveValue("search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);

  // The mounted second row moves up, and a click on it must use its new place and query.
  await userEvent.fill(search, "search-second");
  await expect.element(results.getByRole("option")).toHaveLength(1);
  await results.getByRole("option", { name: new RegExp(second.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  expect(useSearchQueryHistoryStore.getState().queries[0]).toBe("search-second");
});

it("finds threads by the project group's name their rows show", async () => {
  const repositoryIdentity = {
    canonicalKey: "github.com/acme/render",
    locator: {
      source: "git-remote" as const,
      remoteName: "origin",
      remoteUrl: "https://github.com/acme/render.git",
    },
    name: "render",
    displayName: "acme/render",
  };
  // A group takes the repository's name only once it holds a second copy.
  const { app, search, results } = await openSearchApp([], {
    repositoryIdentity,
    extraProjects: [
      { id: ProjectId.make("project-render-copy"), title: "render-copy", repositoryIdentity },
    ],
  });
  await using _app = app;
  await userEvent.fill(search, "acme");
  await expect.element(results.getByRole("option")).toHaveLength(2);
});

it("reopens and clears recent searches", async () => {
  const { app, search, results, recent, clearSearch, clearHistory } = await openSearchApp([
    "search-",
  ]);
  await using _app = app;
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  const saved = recent.getByRole("option", { name: "search-", exact: true });
  await expect.element(saved).toBeVisible();
  await userEvent.fill(search, "no matching thread");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(recent.getByRole("option", { name: "no matching thread" })).toBeVisible();
  await saved.click();
  await expect.element(search).toHaveValue("search-");
  await expect.element(search).toHaveFocus();
  await expect.element(results.getByRole("option")).toHaveLength(2);
  await clearSearch.click();
  await expect.element(saved).toHaveLength(1);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(search).toHaveValue("search-");
  await userEvent.keyboard("{Escape}{Escape}");
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  await clearHistory.click();
  await expect.element(search).toHaveFocus();
  await expect.element(search).toHaveValue("");
  await expect.element(recent).not.toBeInTheDocument();
});

it("shares recent searches across tabs and keeps them for the session when storage is full", async () => {
  const { app, router, search, results, recent, clearHistory } = await openSearchApp();
  await using _app = app;
  localStorage.setItem(
    storageKey,
    JSON.stringify({ state: { queries: ["other tab"] }, version: 0 }),
  );
  await userEvent.fill(search, "current tab");
  await userEvent.keyboard("{Escape}");
  await expect.element(recent.getByRole("option", { name: "other tab" })).toBeVisible();
  localStorage.removeItem(storageKey);
  window.dispatchEvent(new StorageEvent("storage", { key: storageKey, storageArea: localStorage }));
  await expect.element(recent).not.toBeInTheDocument();

  const setItem = Storage.prototype.setItem;
  using _quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === storageKey) throw new DOMException("Storage is full", "QuotaExceededError");
    setItem.call(this, key, value);
  });
  await userEvent.fill(search, "search-");
  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  await userEvent.fill(search, "session only");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(recent.getByRole("option", { name: "search-" })).toBeVisible();
  await expect.element(recent.getByRole("option", { name: "session only" })).toBeVisible();
  await clearHistory.click();
  await expect.element(recent).not.toBeInTheDocument();
});

it("widens the header icon buttons' touch targets without covering each other", async () => {
  const touch = async (enabled: boolean) => {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: 1 });
  };
  await touch(true);
  await using _touch = { [Symbol.asyncDispose]: () => touch(false) };
  const { app } = await openSearchApp();
  await using _app = app;
  const projectsLocator = page.getByRole("combobox", { name: "Projects" });
  await expect.element(projectsLocator).toBeVisible();
  const projects = projectsLocator.element();
  const newThread = page.getByRole("button", { name: "New thread" }).element();
  const hit = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("button");
  const box = newThread.getBoundingClientRect();
  expect(hit(box.left + box.width / 2, box.bottom + 8)).toBe(newThread);
  const edge = projects.getBoundingClientRect();
  expect(hit(edge.right - 2, edge.top + edge.height / 2)).toBe(projects);
});

const GAME = ProjectId.make("game");
const board = JSON.stringify(
  encodeBoard({
    ...EMPTY_BOARD,
    plan: Schema.decodeSync(StagerowBoard.fields.plan)({
      title: "Space Game",
      summary: "",
      tasks: [
        { id: "art", title: "Draw the ships", department: "Art", description: "Draw them" },
        {
          id: "code",
          title: "Build the game",
          department: "Code",
          description: "Build it",
          dependsOn: ["art"],
        },
      ],
    }),
  }),
);

it("lists projects that have a board, opens one beside the sidebar and saves an uploaded picture", async () => {
  await page.viewport(1280, 800);
  using stack = new DisposableStack();
  stack.defer(() => localStorage.clear());
  stack.use(
    installFakeEnvironment([threadWithHistory("one", 1), threadWithHistory("two", 1)], {
      extraProjects: [{ id: GAME, title: "Space Game" }],
    }),
  );
  stack.use(
    answerRpc(WS_METHODS.projectsReadFile, (input: ProjectReadFileInput) => {
      const exists = input.cwd.endsWith("Space Game") && input.relativePath === STAGEROW_BOARD_PATH;
      const contents = exists ? board : "";
      return Effect.succeed({
        relativePath: input.relativePath,
        contents,
        byteLength: contents.length,
        truncated: false,
        exists,
      });
    }),
  );
  const written: ProjectWriteFileInput[] = [];
  stack.use(
    answerRpc(WS_METHODS.projectsWriteFile, (input: ProjectWriteFileInput) => {
      written.push(input);
      return Effect.succeed({ relativePath: input.relativePath });
    }),
  );
  const updates: unknown[] = [];
  stack.use(
    answerRpc(WS_METHODS.projectsMutate, (input) => {
      updates.push(input);
      return Effect.never;
    }),
  );
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await using app = await openApp(`/${ENVIRONMENT_ID}/one`);

  const section = app.getByTestId("sidebar-studio-projects");
  const row = section.getByRole("button", { name: "Space Game", exact: true });
  await expect.element(row).toBeVisible();
  // The project with chats but no board stays out of the list.
  expect(section.getByRole("listitem").elements()).toHaveLength(1);

  await userEvent.click(row);
  await expect.element(app.getByText("Draw the ships")).toBeVisible();
  expect(app.container.querySelector('[data-sidebar-state="expanded"]')).not.toBeNull();
  await expect.element(row).toHaveAttribute("aria-current", "page");

  await userEvent.click(section.getByRole("button", { name: "Options for Space Game" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Change picture" }));
  await expect.element(page.getByRole("button", { name: "Upload picture" })).toBeVisible();
  const canvas = new OffscreenCanvas(600, 400);
  canvas.getContext("2d")!.fillRect(0, 0, 600, 400);
  await userEvent.upload(
    document.querySelector<HTMLInputElement>('[role="dialog"] input[type="file"]')!,
    new File([await canvas.convertToBlob()], "ship.png", { type: "image/png" }),
  );
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(written).toMatchObject([
    { relativePath: expect.stringMatching(/^\.stagerow\/icon-\w+\.png$/), encoding: "base64" },
  ]);
  expect(updates[0]).toMatchObject({
    projectId: GAME,
    faviconPath: written[0]!.relativePath,
    projectIcon: null,
  });
});

it("keeps the team's chats out of the sidebar and surfaces the one that waits", async () => {
  await page.viewport(1280, 800);
  using stack = new DisposableStack();
  stack.defer(() => localStorage.clear());
  const projectId = ProjectId.make("team");
  const planner = {
    ...threadWithHistory("stagerow-orchestrator-new", 1),
    projectId,
    unseen: true as const,
  };
  const mine = { ...threadWithHistory("mine", 1), projectId, title: "My own chat" };
  // From before studio threads had marked ids, so only the board tells it apart.
  const older = { ...threadWithHistory("older", 1), projectId, title: "Draw the old ships" };
  stack.use(
    installFakeEnvironment([planner, mine, older], {
      extraProjects: [{ id: projectId, title: "Team" }],
    }),
  );
  const contents = JSON.stringify(
    encodeBoard({
      ...EMPTY_BOARD,
      orchestrator: {
        threadId: older.id,
        modelSelection: older.modelSelection!,
        appliedMessageId: null,
      },
    }),
  );
  stack.use(
    answerRpc(WS_METHODS.projectsReadFile, (input: ProjectReadFileInput) =>
      Effect.succeed({
        relativePath: input.relativePath,
        contents,
        byteLength: contents.length,
        truncated: false,
        exists: true,
      }),
    ),
  );
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await using app = await openApp(`/${ENVIRONMENT_ID}/${mine.id}`);
  await expect.element(app.getByText("My own chat")).toBeVisible();
  await expect.element(app.getByText("Draw the old ships")).not.toBeInTheDocument();
  await expect.element(app.getByText(planner.title)).not.toBeInTheDocument();
  await expect.element(app.getByText("Chats", { exact: true })).toBeVisible();

  const section = app.getByTestId("sidebar-studio-projects");
  const waiting = section.getByRole("button", { name: "The orchestrator replied" });
  await section.getByRole("button", { name: "Project", exact: true }).click();
  // Closing the section does not hide a project that waits.
  await expect.element(waiting).toBeVisible();
  await userEvent.click(waiting);
  await vi.waitFor(() =>
    expect(app.router.state.location).toMatchObject({
      pathname: "/studio",
      search: { project: projectId, view: "plan" },
    }),
  );
});

it("drops the Chats heading when the user has no chat of their own", async () => {
  await page.viewport(1280, 800);
  using stack = new DisposableStack();
  stack.defer(() => localStorage.clear());
  const agent = threadWithHistory("stagerow-task", 1);
  stack.use(installFakeEnvironment([agent]));
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await using app = await openApp(`/${ENVIRONMENT_ID}/${agent.id}`);
  const section = app.getByTestId("sidebar-studio-projects");
  await expect.element(section.getByRole("button", { name: /^Options for/ })).toBeInTheDocument();
  await expect.element(app.getByText("Chats", { exact: true })).not.toBeInTheDocument();
  await expect.element(app.getByText(agent.title)).not.toBeInTheDocument();
});
