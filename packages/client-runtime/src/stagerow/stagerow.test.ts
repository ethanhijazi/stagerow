import { MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  STAGEROW_BOARD_PATH,
  STAGEROW_MANIFEST_PATH,
  STAGEROW_SHARED_NOTES_PATH,
  isStagerowAgentThreadId,
  type StagerowManifest,
  type StagerowNote,
  stagerowNotesPath,
  stagerowVersionPath,
} from "@t3tools/contracts/stagerow";
import { describe, expect, it, vi } from "vite-plus/test";

import { type StagerowPorts, createStagerowController } from "./controller.ts";
import {
  assignModel,
  currentVersion,
  planStages,
  renameVersion,
  setGate,
  setPaused,
  taskStatus,
} from "./engine.ts";
import { parseTaskReport, workspacePath } from "./manifest.ts";
import { addNote, editNote, parseNotes, removeNote } from "./notes.ts";
import { findOutputs } from "./outputs.ts";
import { unmarkedBoardThreads } from "./agentThreads.ts";
import { parsePlan } from "./plan.ts";
import type { ThreadResultSource } from "./threadResult.ts";
import { parseVersionRecord, projectHistory } from "./versions.ts";

const fence = (language: string, value: unknown) =>
  `\`\`\`${language}\n${JSON.stringify(value, null, 2)}\n\`\`\``;

const task = (id: string, dependsOn: ReadonlyArray<string> = [], more = {}) => ({
  id,
  title: `Task ${id}`,
  department: id,
  description: `Do ${id}`,
  dependsOn,
  ...more,
});

const PLAN = {
  title: "Game",
  tasks: [
    task("models"),
    task("sfx"),
    task("vfx", ["models"]),
    task("integration", ["vfx", "sfx"]),
  ],
};

describe("parsePlan", () => {
  it("reads the last tagged block and resolves dependencies written as titles", () => {
    const parsed = parsePlan(
      `First try:\n${fence("stagerow-plan", { title: "Old", tasks: [task("a")] })}\nBetter:\n${fence(
        "stagerow-plan",
        {
          title: "New",
          tasks: [
            { ...task("World_Creation"), title: "Build the World" },
            { ...task("ui"), depends_on: ["Build the World"], dependsOn: undefined },
          ],
        },
      )}`,
    );
    expect(parsed).toMatchObject({
      kind: "plan",
      plan: { title: "New", tasks: [{ id: "world-creation" }, { dependsOn: ["world-creation"] }] },
    });
  });

  it("accepts a plain json fence and ignores unrelated snippets", () => {
    expect(parsePlan(fence("json", PLAN)).kind).toBe("plan");
    expect(parsePlan(`${fence("json", { name: "pkg" })}\nNo plan yet.`).kind).toBe("none");
  });

  it.each([
    ["a loop", [task("a", ["b"]), task("b", ["a"])], /wait on each other: a → b → a/],
    ["an unknown dependency", [task("a", ["ghost"])], /"ghost", which is not in the plan/],
    ["a repeated id", [task("a"), task("a")], /share the id "a"/],
  ])("rejects %s", (_name, tasks, message) => {
    const parsed = parsePlan(fence("stagerow-plan", { title: "Bad", tasks }));
    expect(parsed.kind === "invalid" && parsed.issues.join()).toMatch(message);
  });
});

it("reads reports leniently and keeps paths inside the workspace", () => {
  expect(
    parseTaskReport(
      fence("stagerow-report", { summary: "ok", files: "a.ts", interfaces: ["f()"] }),
    ),
  ).toMatchObject({ status: "completed", files: ["a.ts"], interfaces: [{ name: "f()" }] });
  expect(workspacePath("/w/src/a.ts", "/w/")).toBe("src/a.ts");
  expect(workspacePath("C:\\w\\src\\a.ts", "C:\\w")).toBe("src/a.ts");
  for (const outside of ["/etc/passwd", "../x", ".stagerow/board.json", "/w2/a"])
    expect(workspacePath(outside, "/w")).toBeNull();
});

/** A workspace and server in memory, which windows opened on it share. */
function setup() {
  const files = new Map<string, string>();
  const threads = new Map<
    ThreadId,
    {
      title: string;
      messageId: MessageId;
      text: string;
      status: "running" | "completed" | "failed";
      reply: string;
    }
  >();
  const accepted = new Set<string>();
  const watchers = new Set<() => void>();
  let ids = 0;
  let clock = Date.parse("2026-01-01T00:00:00Z");
  const net = { down: false };
  const online = () => {
    if (net.down) throw new Error("offline");
  };
  const ports: StagerowPorts = {
    workspaceRoot: "/w",
    readFile: async (path) => (online(), files.get(path) ?? null),
    writeFile: async (path, contents, expected) => {
      online();
      if (expected !== null && files.get(path) !== expected) return "changed";
      files.set(path, contents);
      return "written";
    },
    launch: async (message) => {
      if (net.down) return { ok: false, retry: true, error: "offline" };
      if (accepted.has(message.commandId)) return { ok: true };
      accepted.add(message.commandId);
      threads.set(message.threadId, { ...message, status: "running", reply: "" });
      return { ok: true };
    },
    send: async (message) => {
      const thread = threads.get(message.threadId);
      if (thread) Object.assign(thread, { ...message, status: "running" });
      return { ok: true };
    },
    threadPhase: (id) => {
      const thread = threads.get(id);
      return thread === undefined ? "missing" : thread.status === "running" ? "active" : "settled";
    },
    threadTurn: (id) => `${threads.get(id)?.messageId}:${threads.get(id)?.status}`,
    threadError: () => null,
    readThread: async (id) => {
      online();
      const thread = threads.get(id);
      if (thread === undefined) return null;
      return {
        runs: [{ id: "r", ordinal: 1, status: thread.status, userMessageId: thread.messageId }],
        attempts: [],
        providerTurns: [],
        turnItems: [],
        checkpoints: [],
        messages: [{ id: `reply-${id}`, role: "assistant", runId: "r", text: thread.reply }],
      } as unknown as ThreadResultSource;
    },
    watchThreads: (_ids, onChange) => {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
    saveSnapshot: async (version) => (online(), { saved: true, ref: `refs/versions/${version}` }),
    newId: () => `id-${(ids += 1)}`,
    // oxlint-disable-next-line effecttsgo/global-date -- a counted clock
    now: () => new Date((clock += 1_000)).toISOString(),
  };
  const byTitle = (title: string) => [...threads.values()].filter((t) => t.title === title);
  return {
    files,
    net,
    ports,
    byTitle,
    titles: () => [...threads.values()].map((thread) => thread.title),
    finish: (title: string, report: unknown, status: "completed" | "failed" = "completed") => {
      const thread = byTitle(title).at(-1);
      if (!thread) throw new Error(`No thread for ${title}`);
      Object.assign(thread, { status, reply: fence("stagerow-report", report) });
      for (const notify of watchers) notify();
    },
    /** The orchestrator's answer, as a later message in its thread. */
    answer: (plan: unknown) => {
      const thread = byTitle("Orchestrator").at(-1);
      Object.assign(thread ?? {}, { status: "completed", reply: fence("stagerow-plan", plan) });
      for (const notify of watchers) notify();
    },
    manifest: () => JSON.parse(files.get(STAGEROW_MANIFEST_PATH) ?? "null") as StagerowManifest,
    /** A window with the plan on the board and every task staffed. */
    async plan() {
      const controller = createStagerowController(ports);
      await controller.refresh();
      const model = { instanceId: ProviderInstanceId.make("codex"), model: "m" };
      await controller.startPlanning("A game", model);
      const orchestrator = byTitle("Orchestrator")[0];
      Object.assign(orchestrator ?? {}, {
        status: "completed",
        reply: fence("stagerow-plan", PLAN),
      });
      for (const notify of watchers) notify();
      await vi.waitFor(() => expect(controller.getState().board.plan?.title).toBe("Game"));
      await controller.change(
        assignModel(
          PLAN.tasks.map(({ id }) => id),
          model,
        ),
      );
      return controller;
    },
  };
}

const statuses = (controller: Awaited<ReturnType<ReturnType<typeof setup>["plan"]>>) => {
  const { board } = controller.getState();
  return Object.fromEntries(board.plan?.tasks.map((t) => [t.id, taskStatus(board, t)]) ?? []);
};

describe("a run", () => {
  it("starts independent tasks together, hands the manifest on and finishes", async () => {
    const world = setup();
    const studio = await world.plan();
    expect(planStages(studio.getState().board.plan!).map((s) => s.map(({ id }) => id))).toEqual([
      ["models", "sfx"],
      ["vfx"],
      ["integration"],
    ]);
    await studio.start();
    await vi.waitFor(() =>
      expect(world.titles()).toEqual(["Orchestrator", "Task models", "Task sfx"]),
    );
    expect(statuses(studio)).toEqual({
      models: "running",
      sfx: "running",
      vfx: "waiting",
      integration: "waiting",
    });
    world.finish("Task models", { summary: "Hero mesh", files: ["/w/hero.glb"], assets: ["Hero"] });
    await vi.waitFor(() => expect(world.titles()).toContain("Task vfx"));
    expect(world.byTitle("Task vfx")[0]?.text).toContain("hero.glb");
    world.finish("Task vfx", { summary: "Trails", files: [] });
    world.finish("Task sfx", { summary: "Steps", files: [] });
    await vi.waitFor(() => expect(world.titles()).toContain("Task integration"));
    world.finish("Task integration", { summary: "Joined", files: [] });
    await vi.waitFor(() => expect(studio.getState().board.run?.status).toBe("completed"));
    expect(world.manifest().tasks).toHaveLength(4);
    expect(studio.getState().board.activity).toHaveLength(4);
  });

  it("holds dependents behind a gate, through a change request, until approval", async () => {
    const world = setup();
    const studio = await world.plan();
    await studio.change(setGate("models", true));
    await studio.start();
    await vi.waitFor(() => expect(world.titles()).toContain("Task models"));
    world.finish("Task models", { summary: "v1", files: [] });
    await vi.waitFor(() => expect(statuses(studio).models).toBe("awaiting_approval"));
    await studio.requestChanges("models", "Bigger sword");
    await vi.waitFor(() => expect(world.byTitle("Task models")[0]?.text).toContain("Bigger sword"));
    await vi.waitFor(() => expect(statuses(studio).models).toBe("running"));
    world.finish("Task models", { summary: "v2", files: [] });
    await vi.waitFor(() => expect(statuses(studio).models).toBe("awaiting_approval"));
    expect(world.titles()).not.toContain("Task vfx");
    await studio.approve("models");
    await vi.waitFor(() => expect(world.titles()).toContain("Task vfx"));
    expect(world.manifest().tasks).toMatchObject([{ summary: "v2", status: "done" }]);
  });

  it("stops at blocked and failed tasks, and goes on after a retry", async () => {
    const world = setup();
    const studio = await world.plan();
    await studio.start();
    await vi.waitFor(() => expect(world.titles()).toContain("Task models"));
    world.finish("Task models", { status: "blocked", summary: "No Blender" });
    await vi.waitFor(() => expect(statuses(studio).models).toBe("failed"));
    expect(studio.getState().board.run?.tasks.models?.error).toBe("No Blender");
    expect(statuses(studio).vfx).toBe("waiting");
    await studio.retry("models");
    await vi.waitFor(() => expect(world.byTitle("Task models")).toHaveLength(2));
    world.finish("Task models", { summary: "ok", files: [] });
    await vi.waitFor(() => expect(world.titles()).toContain("Task vfx"));
  });

  it("launches each task once with two windows open, and resumes in a new one", async () => {
    const world = setup();
    const first = await world.plan();
    const second = createStagerowController(world.ports);
    await second.refresh();
    await Promise.all([first.start(), second.start()]);
    await second.refresh();
    await vi.waitFor(() => expect(statuses(second).sfx).toBe("running"));
    expect(world.titles().toSorted()).toEqual(["Orchestrator", "Task models", "Task sfx"]);
    first.dispose();
    second.dispose();
    world.finish("Task models", { summary: "done while closed", files: [] });
    const third = createStagerowController(world.ports);
    await third.refresh();
    await vi.waitFor(() => expect(world.titles()).toContain("Task vfx"));
  });

  it("resends a launch that was saved but never answered", async () => {
    const world = setup();
    const studio = await world.plan();
    const lossy: StagerowPorts = {
      ...world.ports,
      launch: async () => ({ ok: false, retry: true, error: "lost" }),
    };
    studio.dispose();
    const crashed = createStagerowController(lossy);
    await crashed.refresh();
    await crashed.start();
    await vi.waitFor(() =>
      expect(crashed.getState().board.run?.tasks.models?.state).toBe("launching"),
    );
    const saved = crashed.getState().board.run?.tasks.models?.threadId;
    crashed.dispose();
    const next = createStagerowController(world.ports);
    await next.refresh();
    await vi.waitFor(() => expect(next.getState().board.run?.tasks.models?.state).toBe("running"));
    expect(next.getState().board.run?.tasks.models?.threadId).toBe(saved);
    // Thread lists leave out every id the studio marked, so a board never has to name them.
    expect(saved && isStagerowAgentThreadId(saved)).toBe(true);
    expect(unmarkedBoardThreads(world.files.get(STAGEROW_BOARD_PATH)!)).toEqual([]);
  });

  it("starts nothing new while paused", async () => {
    const world = setup();
    const studio = await world.plan();
    await studio.start();
    await vi.waitFor(() => expect(world.titles()).toContain("Task models"));
    await studio.change(setPaused(true));
    world.finish("Task models", { summary: "ok", files: [] });
    await vi.waitFor(() => expect(statuses(studio).models).toBe("done"));
    expect(world.titles()).not.toContain("Task vfx");
    await studio.change(setPaused(false));
    await vi.waitFor(() => expect(world.titles()).toContain("Task vfx"));
  });
});

describe("versions", () => {
  const model = { instanceId: ProviderInstanceId.make("codex"), model: "m" };

  /** Version 1 with one task done and one failed. */
  async function finished() {
    const world = setup();
    const studio = await world.plan();
    await studio.start();
    await vi.waitFor(() => expect(world.titles()).toContain("Task sfx"));
    world.finish("Task models", {
      summary: "Hero mesh",
      files: ["hero.glb"],
      interfaces: [{ name: "Hero.spawn()", description: "Puts the hero down" }],
      decisions: ["One unit is a meter"],
    });
    world.finish("Task sfx", { status: "blocked", summary: "No microphone" });
    await vi.waitFor(() => expect(world.titles()).toContain("Task vfx"));
    await vi.waitFor(() => expect(statuses(studio).sfx).toBe("failed"));
    return { world, studio };
  }

  it("reads a board from before versions as Version 1, with nothing lost", async () => {
    const { world, studio } = await finished();
    const { versions: _versions, ...old } = JSON.parse(world.files.get(STAGEROW_BOARD_PATH)!);
    world.files.set(STAGEROW_BOARD_PATH, JSON.stringify(old));
    await studio.refresh();
    const { board } = studio.getState();
    expect(board.versions).toMatchObject([{ number: 1, name: null, finishedAt: null }]);
    expect(board.run?.tasks).toMatchObject({ models: { state: "done" }, sfx: { state: "failed" } });
  });

  it("starts the next one from a saved record and a fresh, informed orchestrator", async () => {
    const { world, studio } = await finished();
    // An agent is still at work, so nothing may be left behind.
    await expect(studio.startNextVersion("Add a boss", model)).rejects.toThrow();
    expect(world.files.has(stagerowVersionPath(1))).toBe(false);
    world.finish("Task vfx", { summary: "Trails", files: ["trail.png"] });
    await vi.waitFor(() => expect(statuses(studio).vfx).toBe("done"));
    await studio.change(renameVersion(1, " First playable "));
    const before = studio.getState().board;

    expect(await studio.startNextVersion("Add a boss", model)).toEqual({ ok: true });
    const { board } = studio.getState();
    expect(board).toMatchObject({ plan: null, run: null, assignments: {}, gates: {} });
    expect(board.versions).toMatchObject([
      { number: 1, name: "First playable", request: "A game", snapshot: { saved: true } },
      { number: 2, name: null, request: "Add a boss", finishedAt: null },
    ]);
    expect(board.versions[0]?.finishedAt).not.toBeNull();
    const record = parseVersionRecord(world.files.get(stagerowVersionPath(1))!);
    expect(record?.board.run).toEqual(before.run);
    expect(record?.board.assignments).toEqual(before.assignments);
    expect(record?.manifest?.tasks).toHaveLength(2);

    expect(world.byTitle("Orchestrator")).toHaveLength(2);
    const orchestrator = world.byTitle("Orchestrator")[1];
    expect(isStagerowAgentThreadId(board.orchestrator!.threadId)).toBe(true);
    // Opens on the user's words, then holds everything the first orchestrator knew.
    expect(orchestrator?.text.startsWith("Add a boss\n")).toBe(true);
    for (const known of [
      'Version 1, "First playable"',
      "The user asked for: A game",
      "Hero mesh",
      "hero.glb",
      "trail.png",
      "`Hero.spawn()`: Puts the hero down",
      "One unit is a meter",
      "Task sfx (`sfx`): failed: No microphone",
      "Task integration (`integration`): never started",
      "Look at the project's real files before you plan",
      "That request is Version 2",
    ])
      expect(orchestrator?.text).toContain(known);

    world.answer({ title: "Game", tasks: [task("boss")] });
    await vi.waitFor(() => expect(studio.getState().board.plan?.tasks).toHaveLength(1));
    await studio.change(assignModel(["boss"], model));
    await studio.start();
    await vi.waitFor(() => expect(world.titles()).toContain("Task boss"));
    // The first version's work stays in what agents read, marked as older.
    expect(world.byTitle("Task boss")[0]?.text).toContain("hero.glb");
    expect(world.byTitle("Task boss")[0]?.text).toContain('"earlierVersion": true');
    world.finish("Task boss", { summary: "Boss", files: ["boss.glb"] });
    await vi.waitFor(() => expect(studio.getState().board.run?.status).toBe("completed"));
    expect(world.manifest().tasks.map(({ taskId }) => taskId)).toEqual(["models", "vfx", "boss"]);

    await studio.startNextVersion("Now a menu", model);
    const third = world.byTitle("Orchestrator")[2]?.text;
    for (const known of ["Hero mesh", "boss.glb", "The user asked for: Add a boss", "Version 3"])
      expect(third).toContain(known);
    const second = parseVersionRecord(world.files.get(stagerowVersionPath(2))!);
    expect(second?.board.activity.map(({ taskId }) => taskId)).toEqual(["boss"]);
  });

  it("leaves the board alone when the new orchestrator can't start or another window was first", async () => {
    const { world, studio } = await finished();
    world.finish("Task vfx", { summary: "Trails", files: [] });
    await vi.waitFor(() => expect(statuses(studio).vfx).toBe("done"));
    const broken = createStagerowController({
      ...world.ports,
      launch: async () => ({ ok: false, retry: false, error: "signed out" }),
    });
    expect(await broken.startNextVersion("Add a boss", model)).toMatchObject({ ok: false });
    expect(currentVersion(broken.getState().board).number).toBe(1);
    expect(broken.getState().board.run).not.toBeNull();
    broken.dispose();

    await createStagerowController(world.ports).startNextVersion("Add a boss", model);
    await expect(studio.startNextVersion("Add a shop", model)).rejects.toThrow();
    await studio.refresh();
    expect(studio.getState().board.versions.map(({ request }) => request)).toEqual([
      "A game",
      "Add a boss",
    ]);
  });

  it("keeps a finished plan when its orchestrator sends another", async () => {
    const world = setup();
    const studio = await world.plan();
    await studio.change((board) => ({
      ...board,
      run: { id: "r", status: "completed", startedAt: "", endedAt: "", tasks: {} },
    }));
    world.answer({ title: "Another", tasks: [task("other")] });
    // The same thread and turn, so a new window is what reads it again.
    const next = createStagerowController({
      ...world.ports,
      readThread: async (id) => {
        const source = await world.ports.readThread(id);
        return (
          source && {
            ...source,
            messages: source.messages.map((message) => ({ ...message, id: MessageId.make("new") })),
          }
        );
      },
    });
    await next.refresh();
    await vi.waitFor(() => expect(next.getState().planHeld).toBe(true));
    expect(next.getState().board.plan?.title).toBe("Game");
  });

  it("stays a readable size however long the project gets", async () => {
    const { world, studio } = await finished();
    world.finish("Task vfx", { summary: "Trails", files: [] });
    await vi.waitFor(() => expect(statuses(studio).vfx).toBe("done"));
    await studio.startNextVersion("Add a boss", model);
    const version = studio.getState().board.versions[0]!;
    const record = parseVersionRecord(world.files.get(stagerowVersionPath(1))!)!;
    const long = "word ".repeat(2_000);
    const big = {
      ...record,
      board: {
        ...record.board,
        plan: {
          ...record.board.plan!,
          tasks: Array.from({ length: 40 }, (_, n) => ({
            ...record.board.plan!.tasks[0]!,
            id: `models-${n}` as never,
          })),
        },
      },
      manifest: {
        ...record.manifest!,
        tasks: Array.from({ length: 40 }, (_, n) => ({
          ...record.manifest!.tasks[0]!,
          taskId: `models-${n}` as never,
          summary: long,
          files: Array.from({ length: 500 }, (_, file) => `assets/${n}/${file}.png`),
          decisions: [long, long],
        })),
      },
    };
    const past = Array.from({ length: 30 }, (_, n) => ({
      version: { ...version, number: n + 1, name: null },
      record: big,
    }));
    const history = projectHistory([
      ...past,
      { version: { ...version, number: 31 }, record: null },
    ]);
    expect(history.length).toBeLessThan(40_000);
    expect(projectHistory(past).length).toBeLessThan(40_000);
    expect(history).toContain(stagerowVersionPath(1));
    expect(history).toContain("record can't be read");
  });
});

describe("sticky notes", () => {
  const model = { instanceId: ProviderInstanceId.make("codex"), model: "m" };
  const note = (id: string, text: string, shared = false): StagerowNote => ({
    id,
    x: 0,
    y: 0,
    text,
    color: "yellow",
    shared,
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  const saved = (world: ReturnType<typeof setup>, version = 1) =>
    parseNotes(world.files.get(stagerowNotesPath(version)) ?? "")?.map(({ text }) => text);

  it("gives the orchestrators the shared ones and never says a private one", async () => {
    const world = setup();
    const studio = await world.plan();
    studio.notes.change(
      addNote(note("a", "Prices are in Canadian dollars.\nNo exceptions.", true)),
    );
    studio.notes.change(addNote(note("b", "I am not sure about Dave", false)));
    studio.notes.change(addNote(note("c", "Changed my mind on this", true)));
    studio.notes.change(editNote("c", { shared: false }));
    // The one that is planning reads the file; a new one is told.
    await vi.waitFor(() =>
      expect(world.files.get(STAGEROW_SHARED_NOTES_PATH)).toContain(
        "- (Version 1) Prices are in Canadian dollars.\n  No exceptions.",
      ),
    );
    await studio.startPlanning("A better game", model);
    await studio.change((board) => ({
      ...board,
      run: { id: "r", status: "completed", startedAt: "", endedAt: "", tasks: {} },
    }));
    await studio.startNextVersion("Add a boss", model);
    // A new version starts with an empty board of its own.
    expect(studio.notes.getState().notes).toEqual([]);
    studio.notes.change(addNote(note("d", "The boss is a trailer", true)));
    await vi.waitFor(() => expect(saved(world, 2)).toEqual(["The boss is a trailer"]));
    expect(saved(world)).toHaveLength(3);

    const [first, again, next] = world.byTitle("Orchestrator").map(({ text }) => text);
    for (const text of [first, again, next]) expect(text).toContain(STAGEROW_SHARED_NOTES_PATH);
    expect(first).not.toContain("# Notes from the user");
    for (const text of [again, next]) expect(text).toContain("Prices are in Canadian dollars.");
    await vi.waitFor(() =>
      expect(world.files.get(STAGEROW_SHARED_NOTES_PATH)).toContain("(Version 2) The boss"),
    );
    const records = [...world.files].filter(([path]) => !path.startsWith(".stagerow/notes/"));
    for (const secret of ["Dave", "Changed my mind"])
      expect(JSON.stringify([records, world.byTitle("Orchestrator")])).not.toContain(secret);
  });

  it("keeps both windows' notes, and what was written while the server was away", async () => {
    const world = setup();
    const first = createStagerowController(world.ports);
    const second = createStagerowController(world.ports);
    await Promise.all([first.refresh(), second.refresh()]);
    first.notes.change(addNote(note("a", "one")));
    await vi.waitFor(() => expect(saved(world)).toEqual(["one"]));
    await second.refresh();
    first.notes.change(addNote(note("b", "two")));
    second.notes.change(addNote(note("c", "three")));
    await vi.waitFor(() => expect(saved(world)?.toSorted()).toEqual(["one", "three", "two"]));

    vi.useFakeTimers();
    try {
      world.net.down = true;
      first.notes.change(editNote("a", { text: "one, offline" }));
      await vi.advanceTimersByTimeAsync(500);
      expect(first.notes.getState().error).not.toBeNull();
      expect(first.notes.getState().notes[0]?.text).toBe("one, offline");
      world.net.down = false;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(first.notes.getState().error).toBeNull();
      expect(saved(world)?.toSorted()).toEqual(["one, offline", "three", "two"]);
    } finally {
      vi.useRealTimers();
    }

    world.files.set(stagerowNotesPath(1), "{ broken");
    await second.refresh();
    second.notes.change(removeNote("a"));
    expect(second.notes.getState().phase).toBe("unreadable");
    expect(world.files.get(stagerowNotesPath(1))).toBe("{ broken");
  });
});

it("never overwrites a board it cannot read, and sets a broken manifest aside", async () => {
  const world = setup();
  world.files.set(STAGEROW_BOARD_PATH, '{"version":2}');
  const studio = createStagerowController(world.ports);
  await studio.refresh();
  expect(studio.getState().phase).toBe("unreadable");
  await studio.change(setGate("a", true));
  expect(world.files.get(STAGEROW_BOARD_PATH)).toBe('{"version":2}');

  world.files.delete(STAGEROW_BOARD_PATH);
  const planned = await world.plan();
  world.files.set(STAGEROW_MANIFEST_PATH, "{ broken");
  await planned.start();
  expect(world.manifest().project).toBe("Game");
  expect([...world.files.values()]).toContain("{ broken");
});

const look = (reported: ReadonlyArray<string>, files: Record<string, string>) =>
  findOutputs(reported, {
    listDirectory: async (folder) => {
      const above = folder === "" ? "" : `${folder}/`;
      const inside = Object.keys(files).filter((path) => path.startsWith(above));
      if (inside.length === 0) return null;
      return inside.map((path) => {
        const [name = "", ...rest] = path.slice(above.length).split("/");
        return { path: above + name, kind: rest.length === 0 ? "file" : "directory" };
      });
    },
    readFile: async (path) => files[path] ?? null,
  });

it("finds the page to open first, and only the reported files that are there", async () => {
  const outputs = await look(["game/help.html", "game/index.html", "game/gone.js", "notes.md"], {
    "game/help.html": "<h1>Help</h1>",
    "game/index.html": '<link rel="icon" href="/favicon.ico"><script src="./game.js"></script>',
    "game/game.js": "",
    "notes.md": "",
  });
  expect(outputs.files).toEqual(["game/help.html", "game/index.html", "notes.md"]);
  expect(outputs.pages.map(({ path }) => path)).toEqual(["game/index.html", "game/help.html"]);
});

it("prefers a built page nobody reported over a source page that needs a build", async () => {
  const source = '<script type="module" src="/src/main.tsx"></script>';
  const files = { "index.html": source, "src/main.tsx": "", "package.json": '{"vite": "1"}' };
  expect((await look(["src/main.tsx"], files)).pages).toEqual([
    { path: "index.html", opens: false },
  ]);
  const built = await look(["src/main.tsx"], {
    ...files,
    "dist/index.html": '<script type="module" crossorigin src="./assets/a.js"></script>',
  });
  expect(built.pages[0]).toEqual({ path: "dist/index.html", opens: true });
  const rooted = await look([], { "dist/index.html": "<script src=/assets/a.js></script>" });
  expect(rooted.pages).toEqual([{ path: "dist/index.html", opens: false }]);
});

it("tells a web server without pages from other code", async () => {
  const server = { "server.js": "", "package.json": '{"dependencies": {"express": "5"}}' };
  expect(await look(["server.js"], server)).toMatchObject({ pages: [], needsServer: true });
  const tool = { "cli.js": "", "package.json": '{"dependencies": {"yargs": "17"}}' };
  expect(await look(["cli.js"], tool)).toMatchObject({ pages: [], needsServer: false });
});
