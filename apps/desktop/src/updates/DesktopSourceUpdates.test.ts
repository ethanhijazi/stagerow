// oxlint-disable effecttsgo/node-builtin-import -- Sets up real git repositories for the updater to read.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";

import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopSourceUpdates from "./DesktopSourceUpdates.ts";

const git = (cwd: string, ...args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { cwd, encoding: "utf8" },
  ).trim();

// Distinct messages, so commits made in the same second never share a hash.
const commit = (cwd: string, message: string) => {
  git(cwd, "commit", "-q", "--allow-empty", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
};

const makeHarness = Effect.fn("makeHarness")(function* (
  options: { readonly isPackaged?: boolean; readonly requestCheckout?: string } = {},
) {
  const root = yield* Effect.acquireRelease(
    Effect.sync(() =>
      NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "source-updates-"))),
    ),
    (path) => Effect.sync(() => NodeFS.rmSync(path, { recursive: true, force: true })),
  );
  const upstream = NodePath.join(root, "upstream");
  const app = NodePath.join(root, "app");
  NodeFS.mkdirSync(upstream);
  git(upstream, "init", "-qb", "main");
  const built = commit(upstream, "first");
  git(root, "clone", "-q", upstream, app);
  NodeFS.writeFileSync(NodePath.join(app, ".git/stagerow-built"), `${built}\n`);
  const request = NodePath.join(options.requestCheckout ?? app, ".git/stagerow-update-request");
  const sent = yield* Queue.unbounded<unknown>();
  const quits: Array<boolean> = [];

  const layerEnvironment = DesktopEnvironment.layer({
    dirname: NodePath.join(app, "apps/desktop/dist-electron"),
    homeDirectory: root,
    platform: "darwin",
    processArch: "arm64",
    appVersion: "0.1.0",
    appPath: NodePath.join(app, "apps/desktop"),
    isPackaged: options.isPackaged ?? false,
    resourcesPath: NodePath.join(root, "resources"),
    runningUnderArm64Translation: false,
  });
  const layer = DesktopSourceUpdates.layer.pipe(
    Layer.provide(layerEnvironment),
    Layer.provide(DesktopConfig.layerTest({ STAGEROW_UPDATE_REQUEST_FILE: request })),
    Layer.provide(
      Layer.succeed(ElectronApp.ElectronApp, {
        quit: Effect.sync(() => void quits.push(NodeFS.existsSync(request))),
      } as unknown as ElectronApp.ElectronApp["Service"]),
    ),
    Layer.provide(
      Layer.succeed(ElectronWindow.ElectronWindow, {
        sendAll: (_channel: string, commitId: unknown) =>
          Queue.offer(sent, commitId).pipe(Effect.asVoid),
      } as unknown as ElectronWindow.ElectronWindow["Service"]),
    ),
    Layer.provide(NodeServices.layer),
  );
  const context = yield* Layer.build(layer);
  const updates = yield* DesktopSourceUpdates.DesktopSourceUpdates.pipe(Effect.provide(context));
  return { updates, upstream, app, request, quits, sent };
});

describe("DesktopSourceUpdates", () => {
  it.effect("offers new commits and quits with a request for the launcher", () =>
    Effect.gen(function* () {
      const { updates, upstream, app, request, quits, sent } = yield* makeHarness();
      expect(yield* updates.updateAndRestart).toBe(false);
      expect(quits).toEqual([]);

      const latest = commit(upstream, "second");
      yield* TestClock.adjust("15 seconds");
      expect(yield* Queue.take(sent)).toBe(latest);
      expect(yield* updates.available).toBe(latest);
      expect(git(app, "rev-parse", "HEAD")).not.toBe(latest);

      // The launcher cannot fast-forward past local commits, so the offer goes away.
      commit(app, "local");
      yield* TestClock.adjust("5 minutes");
      expect(yield* Queue.take(sent)).toBeNull();

      // Someone pulled while the app was open; the running build is still the old one.
      git(app, "reset", "-q", "--hard", latest);
      yield* TestClock.adjust("5 minutes");
      expect(yield* Queue.take(sent)).toBe(latest);

      expect(yield* updates.updateAndRestart).toBe(true);
      expect(quits).toEqual([true]);
      expect(NodeFS.existsSync(request)).toBe(true);
    }),
  );

  it.effect("stays off for packaged builds and another checkout's launcher", () =>
    Effect.gen(function* () {
      for (const options of [{ isPackaged: true }, { requestCheckout: "/elsewhere" }]) {
        const { updates, upstream, app } = yield* makeHarness(options);
        const remote = git(app, "rev-parse", "origin/main");
        commit(upstream, "second");
        yield* TestClock.adjust("1 hour");
        expect(yield* updates.available).toBeNull();
        expect(yield* updates.updateAndRestart).toBe(false);
        expect(git(app, "rev-parse", "origin/main")).toBe(remote);
      }
    }),
  );
});
