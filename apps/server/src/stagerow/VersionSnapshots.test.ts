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
  Layer.provideMerge(CheckpointStore.layer),
  Layer.provide(VcsDriverRegistry.layer),
  Layer.provideMerge(VcsProcess.layer),
  Layer.provideMerge(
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

  it.effect("opens a version's files apart from the project", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { root, git, write } = yield* folder;
      const site = NodePath.join(root, "site");
      yield* git("init", "-b", "main");
      yield* git("config", "user.email", "test@test.com");
      yield* git("config", "user.name", "Test");
      // A filter is a command of the repository's choosing, so none may run.
      yield* git("config", "filter.shout.smudge", "echo filtered");
      yield* write({
        ".gitattributes": "*.css filter=shout",
        "other/private.txt": "not the project's",
        "site/index.html": "one",
        "site/css/main.css": "body{}",
        "site/empty.txt": "",
        "site/App.xcodeproj/project.pbxproj": "{}",
      });
      const photo = new Uint8Array([0, 255, 10, 13, 128, 10]);
      yield* fs.writeFile(NodePath.join(site, "photo.png"), photo);
      yield* fs.symlink("../other/private.txt", NodePath.join(site, "link.txt"));
      yield* fs.symlink("../other", NodePath.join(site, "linked"));
      yield* git("add", ".");
      yield* git("commit", "-m", "first");
      const snapshots = yield* VersionSnapshots.VersionSnapshots;
      yield* snapshots.save(site, input);

      yield* write({ "site/index.html": "two", "site/new.html": "two" });
      const state = Effect.all([
        git("status", "--porcelain", "-uall"),
        git("for-each-ref"),
        git("diff", "--cached", "--raw"),
        git("worktree", "list"),
      ]);
      const before = yield* state;
      const opened = yield* snapshots.open(site, input);
      if (!opened.opened) throw new Error(opened.reason);
      expect(yield* state).toEqual(before);
      expect(yield* fs.readFileString(NodePath.join(site, "index.html"))).toBe("two");

      expect(NodePath.relative(root, opened.root).startsWith("..")).toBe(true);
      const files = yield* fs.readDirectory(opened.root, { recursive: true });
      expect(files.toSorted()).toEqual([
        "App.xcodeproj",
        "App.xcodeproj/project.pbxproj",
        "css",
        "css/main.css",
        "empty.txt",
        "index.html",
        "photo.png",
      ]);
      const read = (file: string) => fs.readFileString(NodePath.join(opened.root, file));
      expect(yield* read("index.html")).toBe("one");
      expect(yield* read("css/main.css")).toBe("body{}");
      expect([...(yield* fs.readFile(NodePath.join(opened.root, "photo.png")))]).toEqual([
        ...photo,
      ]);
      expect(opened.hasAppleApp).toBe(true);

      // The same copy serves until it is gone, and then there is another.
      expect(yield* snapshots.open(site, input)).toEqual(opened);
      yield* fs.remove(opened.root, { recursive: true });
      const again = yield* snapshots.open(site, input);
      if (!again.opened) throw new Error(again.reason);
      expect(yield* fs.exists(NodePath.join(again.root, "index.html"))).toBe(true);

      for (const version of [2, 3, 4, 5]) {
        yield* write({ "site/index.html": `version ${version}` });
        yield* snapshots.save(site, { ...input, version });
        yield* snapshots.open(site, { ...input, version });
      }
      expect(yield* fs.exists(again.root)).toBe(false);
      expect(yield* snapshots.open(site, { ...input, version: 9 })).toEqual({
        opened: false,
        reason: "missing",
      });
    }),
  );

  it.effect("never writes outside its own folder", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { root, git, write } = yield* folder;
      const vcs = yield* VcsProcess.VcsProcess;
      yield* git("init", "-b", "main");
      yield* git("config", "user.email", "test@test.com");
      yield* git("config", "user.name", "Test");
      yield* write({ "index.html": "good", "escaped.txt": "bad" });
      const snapshots = yield* VersionSnapshots.VersionSnapshots;
      const saved = yield* snapshots.save(root, input);
      if (!saved.saved) throw new Error(saved.reason);
      // A tree Git would not make from files, put where the version was kept.
      const tree = (stdin: string) =>
        vcs
          .run({ operation: "test", command: "git", cwd: root, args: ["mktree"], stdin })
          .pipe(Effect.map(({ stdout }) => stdout.trim()));
      const good = yield* git("hash-object", "-w", "index.html");
      const bad = yield* git("hash-object", "-w", "escaped.txt");
      const inner = yield* tree(`100644 blob ${bad}\tescaped.txt\n`);
      const forged = yield* tree(
        `040000 tree ${inner}\t..\n040000 tree ${inner}\t.git\n100644 blob ${good}\tindex.html\n`,
      );
      yield* git("update-ref", saved.ref, yield* git("commit-tree", forged, "-m", "forged"));
      const opened = yield* snapshots.open(root, input);
      if (!opened.opened) throw new Error(opened.reason);
      expect(yield* fs.readDirectory(opened.root, { recursive: true })).toEqual(["index.html"]);
      expect(yield* fs.exists(NodePath.join(opened.root, "..", "escaped.txt"))).toBe(false);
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

  it.effect("removes its copies when the server stops, and any left by one that crashed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { root, git, write } = yield* folder;
      yield* git("init", "-b", "main");
      yield* write({ "index.html": "hi" });
      const { baseDir } = yield* ServerConfig.ServerConfig;
      const left = NodePath.join(baseDir, "caches", "past-versions", "version-left");
      yield* fs.makeDirectory(left, { recursive: true });
      const copy = yield* Effect.scoped(
        Effect.gen(function* () {
          const snapshots = yield* VersionSnapshots.make;
          yield* snapshots.save(root, input);
          const opened = yield* snapshots.open(root, input);
          if (!opened.opened) throw new Error(opened.reason);
          expect(yield* fs.exists(opened.root)).toBe(true);
          return opened.root;
        }),
      );
      expect(yield* fs.exists(copy)).toBe(false);
      expect(yield* fs.exists(left)).toBe(false);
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
