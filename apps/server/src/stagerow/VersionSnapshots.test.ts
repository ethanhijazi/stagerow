// oxlint-disable effecttsgo/node-builtin-import -- joins fixture repo paths inline where yielding Path would only add noise
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { expect } from "vite-plus/test";

import * as CheckpointStore from "../checkpointing/CheckpointStore.ts";
import * as ServerConfig from "../config.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as VersionSnapshots from "./VersionSnapshots.ts";

const layerPlatform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const layerTest = VersionSnapshots.layer.pipe(
  Layer.provide(CheckpointStore.layer),
  Layer.provide(VcsDriverRegistry.layer),
  Layer.provideMerge(VcsProcess.layer),
  Layer.provide(
    ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "stagerow-versions-test-" }),
  ),
  Layer.provideMerge(layerPlatform),
);

const folder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "stagerow-versions-" });
  const vcs = yield* VcsProcess.VcsProcess;
  return {
    root,
    git: (...args: ReadonlyArray<string>) =>
      vcs
        .run({ operation: "test", command: "git", cwd: root, args })
        .pipe(Effect.map(({ stdout }) => stdout.trim())),
    write: Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
      for (const [file, contents] of Object.entries(files)) {
        const target = NodePath.join(root, file);
        yield* fs.makeDirectory(NodePath.dirname(target), { recursive: true });
        yield* fs.writeFileString(target, contents);
      }
    }),
  };
});

const input = { projectId: ProjectId.make("project"), version: 1 };

it.layer(layerTest)("VersionSnapshots", (it) => {
  it.effect("keeps the files without secrets, and leaves the repository as it was", () =>
    Effect.gen(function* () {
      const { root, git, write } = yield* folder;
      yield* git("init", "-b", "main");
      yield* git("config", "user.email", "test@test.com");
      yield* git("config", "user.name", "Test");
      yield* write({ ".gitignore": "dist\nlocal.txt\n", "page.html": "one", ".env.local": "a=1" });
      yield* git("add", "-f", ".");
      yield* git("commit", "-m", "first");
      yield* write({
        "page.html": "two",
        "new.css": "body{}",
        ".env": "KEY=secret",
        ".env.example": "KEY=",
        ".env.local": "a=secret",
        "keys/server.pem": "secret",
        "dist/out.js": "ignored",
        "local.txt": "ignored",
        "staged.txt": "staged",
        "node_modules/pkg/index.js": "package",
        ".stagerow/board.json": "{}",
      });
      yield* git("add", "staged.txt");
      yield* git("add", "-f", "local.txt", ".env");
      const state = Effect.all([
        git("status", "--porcelain", "-uall"),
        git("rev-parse", "HEAD"),
        git("branch", "--all"),
        git("diff", "--cached", "--raw"),
        git("stash", "list"),
      ]);
      const before = yield* state;

      const snapshots = yield* VersionSnapshots.VersionSnapshots;
      const saved = yield* snapshots.save(root, input);
      if (!saved.saved) throw new Error(saved.reason);
      expect(yield* state).toEqual(before);
      expect((yield* git("ls-tree", "-r", "--name-only", saved.ref)).split("\n")).toEqual([
        ".env.example",
        ".env.local",
        ".gitignore",
        "new.css",
        "page.html",
        "staged.txt",
      ]);
      expect(yield* git("show", `${saved.ref}:page.html`)).toBe("two");
      // Committed by the user already, so only its new contents are left out.
      expect(yield* git("show", `${saved.ref}:.env.local`)).toBe("a=1");

      yield* write({ "page.html": "three" });
      const next = yield* snapshots.save(root, { ...input, version: 2 });
      if (!next.saved) throw new Error(next.reason);
      expect(yield* git("show", `${saved.ref}:page.html`)).toBe("two");
      expect(yield* git("show", `${next.ref}:page.html`)).toBe("three");
    }),
  );

  it.effect("works before the first commit", () =>
    Effect.gen(function* () {
      const { root, git, write } = yield* folder;
      yield* git("init", "-b", "main");
      yield* write({ "index.html": "hi", ".env": "KEY=secret" });
      const snapshots = yield* VersionSnapshots.VersionSnapshots;
      const saved = yield* snapshots.save(root, input);
      if (!saved.saved) throw new Error(saved.reason);
      expect(yield* git("ls-tree", "-r", "--name-only", saved.ref)).toBe("index.html");
      expect(yield* git("status", "--porcelain")).toBe("?? .env\n?? index.html");
    }),
  );

  it.effect("says why it kept nothing", () =>
    Effect.gen(function* () {
      const snapshots = yield* VersionSnapshots.VersionSnapshots;
      const plain = yield* folder;
      yield* plain.write({ "index.html": "hi" });
      expect(yield* snapshots.save(plain.root, input)).toEqual({ saved: false, reason: "no_git" });

      const outer = yield* folder;
      yield* outer.git("init");
      yield* outer.write({ ".gitignore": "ignored", "ignored/index.html": "hi" });
      expect(yield* snapshots.save(NodePath.join(outer.root, "ignored"), input)).toEqual({
        saved: false,
        reason: "no_git",
      });

      yield* outer.write({ "inner/index.html": "hi" });
      yield* outer.git("init", "inner");
      yield* outer.git("-C", "inner", "add", ".");
      yield* outer.git("-C", "inner", "config", "user.name", "Test");
      yield* outer.git("-C", "inner", "config", "user.email", "test@test.com");
      yield* outer.git("-C", "inner", "commit", "-m", "inner");
      expect(yield* snapshots.save(outer.root, input)).toEqual({
        saved: false,
        reason: "submodules",
      });
    }),
  );
});
