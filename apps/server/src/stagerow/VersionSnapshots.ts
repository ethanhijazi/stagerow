import { CheckpointRef } from "@t3tools/contracts/baseSchemas";
import type {
  StagerowSnapshot,
  StagerowSnapshotFiles,
  StagerowSnapshotInput,
} from "@t3tools/contracts/stagerow";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";

import * as CheckpointStore from "../checkpointing/CheckpointStore.ts";
import * as ServerConfig from "../config.ts";
import { CHECKPOINT_REFS_PREFIX } from "../vcs/VcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";

export class VersionSnapshots extends Context.Service<
  VersionSnapshots,
  {
    /**
     * Keeps the project's files as they are now under a private Git ref. Leaves the user's
     * branches, index, files and history alone, and never holds ignored files or likely secrets.
     */
    readonly save: (root: string, input: StagerowSnapshotInput) => Effect.Effect<StagerowSnapshot>;
    /**
     * Writes the files a version kept to a folder of the server's own and gives its address. Only
     * reads from the repository. Links are left out, as they could lead out of that folder.
     */
    readonly open: (
      root: string,
      input: StagerowSnapshotInput,
    ) => Effect.Effect<StagerowSnapshotFiles>;
  }
>()("t3/stagerow/VersionSnapshots") {}

/** Beside the checkpoints, whose folder the branch picker and storage cleanup already know. */
const versionRef = ({ projectId, version }: StagerowSnapshotInput) =>
  CheckpointRef.make(
    `${CHECKPOINT_REFS_PREFIX}/${Base64Url.encode(`stagerow-versions:${projectId}`)}/${version}`,
  );

/** Folders left out whole: Stagerow's own, and installed packages nobody told Git to ignore. */
const SKIPPED_FOLDERS = new Set([".stagerow", "node_modules", ".venv"]);
const TEMPLATE = /\.(?:example|sample|template|dist)$/i;
const SECRET =
  /^(?:\.env(?:\..*|rc)?|.*\.(?:env|pem|key|p8|p12|pfx|jks|keystore)|id_(?:rsa|dsa|ecdsa|ed25519)|\.(?:npmrc|netrc|pypirc|git-credentials)|(?:.*[-_.])?(?:credentials?|secrets?)(?:[-_.].*)?\.(?:json|ya?ml|toml|txt|ini)|.*service[-_]?account.*\.json)$/i;

/** What to leave out for this file, or null to keep it. */
function leftOut(file: string): string | null {
  const parts = file.split("/");
  const folder = parts.findIndex((part, index) =>
    index < parts.length - 1 ? SKIPPED_FOLDERS.has(part) : false,
  );
  if (folder !== -1) return parts.slice(0, folder + 1).join("/");
  const name = parts.at(-1) ?? "";
  return SECRET.test(name) && !TEMPLATE.test(name) ? file : null;
}

const LIST_MAX_BYTES = 32 * 1024 * 1024;
/** Each is an argument to Git, and a command line has a limit. */
const MAX_LEFT_OUT = 200;

/** Opening another version removes the copy that was opened longest ago. */
const MAX_COPIES = 4;
const COPY_MAX_BYTES = 512 * 1024 * 1024;
const COPY_MAX_FILES = 50_000;
/** Read into memory at a time, unless one file alone is larger. */
const BATCH_BYTES = 16 * 1024 * 1024;
const APPLE_APP = /(?:^|\/)(?:[^/]+\.(?:xcodeproj|xcworkspace)\/|Package\.swift$)/;

interface KeptFile {
  readonly oid: string;
  readonly size: number;
  readonly path: string;
}

/** Git itself refuses most of these names, but anything that can write to a repository can forge one. */
const isSafePath = (file: string) =>
  file
    .split("/")
    .every(
      (part) =>
        part !== "" &&
        part !== "." &&
        part !== ".." &&
        part.toLowerCase() !== ".git" &&
        !/[\\:\0]/.test(part),
    );

/** The plain files in an `ls-tree -r -l -z` listing: no links, no other repositories. */
const keptFiles = (listing: string): ReadonlyArray<KeptFile> =>
  listing.split("\0").flatMap((line) => {
    const entry = /^100\d{3} blob ([0-9a-f]+) +(\d+)\t([^]+)$/.exec(line);
    return entry === null || !isSafePath(entry[3]!)
      ? []
      : [{ oid: entry[1]!, size: Number(entry[2]), path: entry[3]! }];
  });

function inBatches(files: ReadonlyArray<KeptFile>) {
  const batches: KeptFile[][] = [];
  let bytes = Infinity;
  for (const file of files) {
    if (bytes + file.size > BATCH_BYTES || batches.at(-1)!.length >= 1000) {
      batches.push([]);
      bytes = 0;
    }
    batches.at(-1)!.push(file);
    bytes += file.size;
  }
  return batches;
}

/** Each file's bytes in `git cat-file --batch` output, or null when it is not what was asked for. */
function contentsIn(output: Buffer, files: ReadonlyArray<KeptFile>) {
  const contents: Buffer[] = [];
  let at = 0;
  for (const { oid, size } of files) {
    const header = `${oid} blob ${size}\n`;
    const start = at + header.length;
    if (output.toString("latin1", at, start) !== header || output.length < start + size + 1)
      return null;
    contents.push(output.subarray(start, start + size));
    at = start + size + 1;
  }
  return contents;
}

/** @public */
export const make = Effect.gen(function* () {
  const checkpoints = yield* CheckpointStore.CheckpointStore;
  const vcsProcess = yield* VcsProcess.VcsProcess;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { baseDir } = yield* ServerConfig.ServerConfig;

  // Copies never outlive the server. Any already here are from one that could not clean up.
  const copiesDir = path.join(baseDir, "caches", "past-versions");
  const removeCopy = (folder: string) =>
    fs.remove(folder, { recursive: true, force: true }).pipe(Effect.ignore);
  const abandoned = yield* fs
    .readDirectory(copiesDir)
    .pipe(Effect.orElseSucceed((): string[] => []));
  const swept = yield* Effect.forEach(abandoned, (name) => removeCopy(path.join(copiesDir, name)), {
    discard: true,
  }).pipe(Effect.forkScoped);
  /** By project folder and commit, the one opened last at the end. */
  const copies = new Map<string, Extract<StagerowSnapshotFiles, { opened: true }>>();
  yield* Effect.addFinalizer(() =>
    Effect.forEach(copies.values(), ({ root }) => removeCopy(root), { discard: true }),
  );
  const opening = yield* Semaphore.make(1);

  const save: VersionSnapshots["Service"]["save"] = Effect.fn("VersionSnapshots.save")(
    function* (root, input) {
      const skipped = (reason: Extract<StagerowSnapshot, { saved: false }>["reason"]) => ({
        saved: false as const,
        reason,
      });
      const git = (args: ReadonlyArray<string>) =>
        vcsProcess.run({
          operation: "VersionSnapshots.save",
          command: "git",
          cwd: root,
          args,
          allowNonZeroExit: true,
          maxOutputBytes: LIST_MAX_BYTES,
          outputMode: "truncate",
          env: { GIT_OPTIONAL_LOCKS: "0" },
        });
      return yield* Effect.gen(function* () {
        if (!(yield* checkpoints.isGitRepository(root))) return skipped("no_git");
        // A folder its repository ignores has nothing in Git to keep.
        if ((yield* git(["check-ignore", "-q", "--", root])).exitCode === 0)
          return skipped("no_git");
        // Each submodule is a repository of its own, whose secrets this does not look for.
        const submodules = yield* git(["submodule", "status"]);
        if (submodules.exitCode === 0 && submodules.stdout.trim() !== "")
          return skipped("submodules");
        const lists = yield* Effect.all([
          git(["ls-files", "-z", "--others", "--exclude-standard", "--", "."]),
          git(["ls-files", "-z", "--modified", "--", "."]),
          git(["diff", "--cached", "--name-only", "--relative", "-z", "--", "."]),
          git(["ls-files", "-z", "--cached", "--ignored", "--exclude-standard", "--", "."]),
        ]);
        if (lists.some((list) => list.exitCode !== 0)) return skipped("failed");
        if (lists.some((list) => list.stdoutTruncated)) return skipped("too_large");
        const [untracked = [], modified = [], staged = [], ignored = []] = lists.map((list) =>
          list.stdout.split("\0").filter((file) => file !== ""),
        );
        // Git names a repository inside this one as a folder, and keeps none of its files.
        if (untracked.some((file) => file.endsWith("/") && leftOut(file) === null))
          return skipped("submodules");
        const ignoredFiles = new Set(ignored);
        const excludePaths = new Set([
          ...[...untracked, ...modified, ...staged].flatMap((file) => leftOut(file) ?? []),
          // A capture also takes what is staged, even if an ignore rule covers it.
          ...staged.filter((file) => ignoredFiles.has(file)),
        ]);
        if (excludePaths.size > MAX_LEFT_OUT) return skipped("too_large");
        const ref = versionRef(input);
        yield* checkpoints.captureCheckpoint({
          cwd: root,
          checkpointRef: ref,
          excludePaths: [...excludePaths],
        });
        return { saved: true as const, ref };
      }).pipe(
        Effect.catch((error) =>
          error._tag === "VcsCheckpointSizeLimitError"
            ? Effect.succeed(skipped("too_large"))
            : Effect.as(
                Effect.logWarning("could not keep a version's files", { cause: error }),
                skipped("failed"),
              ),
        ),
      );
    },
  );

  const open: VersionSnapshots["Service"]["open"] = Effect.fn("VersionSnapshots.open")(
    function* (root, input) {
      const unopened = (reason: Extract<StagerowSnapshotFiles, { opened: false }>["reason"]) => ({
        opened: false as const,
        reason,
      });
      const git = (
        args: ReadonlyArray<string>,
        more: Pick<VcsProcess.VcsProcessInput, "stdin" | "onStdoutChunk"> = {},
      ) =>
        vcsProcess.run({
          operation: "VersionSnapshots.open",
          command: "git",
          cwd: root,
          args,
          allowNonZeroExit: true,
          timeoutMs: 120_000,
          maxOutputBytes: more.onStdoutChunk === undefined ? LIST_MAX_BYTES : 1024,
          outputMode: "truncate",
          // What was kept is what is shown, and looking at it never goes online.
          env: { GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
          ...more,
        });
      return yield* Effect.gen(function* () {
        const [found, prefix] = yield* Effect.all([
          git(["rev-parse", "--verify", "--quiet", `${versionRef(input)}^{commit}`]),
          git(["rev-parse", "--show-prefix"]),
        ]);
        const commit = found.stdout.trim();
        if (found.exitCode !== 0 || commit === "" || prefix.exitCode !== 0)
          return unopened("missing");

        const key = `${root}\0${commit}`;
        const earlier = copies.get(key);
        copies.delete(key);
        if (earlier !== undefined && (yield* fs.exists(earlier.root))) {
          copies.set(key, earlier);
          return earlier;
        }

        // The project can be one folder of a larger repository, whose other files are not its own.
        const folder = prefix.stdout.replace(/\/?\n$/, "");
        const list = yield* git([
          "ls-tree",
          "-r",
          "-l",
          "-z",
          "--full-tree",
          `${commit}:${folder}`,
        ]);
        if (list.exitCode !== 0) return unopened("missing");
        const files = keptFiles(list.stdout);
        if (
          list.stdoutTruncated ||
          files.length > COPY_MAX_FILES ||
          files.reduce((total, { size }) => total + size, 0) > COPY_MAX_BYTES
        )
          return unopened("too_large");

        yield* Fiber.await(swept);
        yield* fs.makeDirectory(copiesDir, { recursive: true });
        // Made with a name nobody can guess, for this user alone.
        const copy = yield* fs.makeTempDirectory({ directory: copiesDir, prefix: "version-" });
        const written = yield* Effect.gen(function* () {
          for (const folder of new Set(files.map((file) => path.dirname(file.path))))
            yield* fs.makeDirectory(path.join(copy, folder), { recursive: true });
          for (const batch of inBatches(files)) {
            const chunks: Uint8Array[] = [];
            // Gives the bytes as Git holds them, and so runs none of the repository's filters.
            yield* git(["cat-file", "--batch"], {
              stdin: batch.map(({ oid }) => `${oid}\n`).join(""),
              onStdoutChunk: (chunk) => void chunks.push(chunk),
            });
            const contents = contentsIn(Buffer.concat(chunks), batch);
            if (contents === null) return false;
            yield* Effect.forEach(
              batch,
              (file, index) => fs.writeFile(path.join(copy, file.path), contents[index]!),
              { concurrency: 8, discard: true },
            );
          }
          return true;
        }).pipe(
          Effect.onExit((exit) =>
            Exit.isSuccess(exit) && exit.value ? Effect.void : removeCopy(copy),
          ),
        );
        if (!written) return unopened("failed");

        const opened = {
          opened: true as const,
          root: copy,
          hasAppleApp: files.some((file) => APPLE_APP.test(file.path)),
        };
        copies.set(key, opened);
        for (const [oldest, { root: old }] of copies) {
          if (copies.size <= MAX_COPIES) break;
          copies.delete(oldest);
          yield* removeCopy(old);
        }
        return opened;
      }).pipe(
        opening.withPermits(1),
        Effect.catch((error) =>
          Effect.as(
            Effect.logWarning("could not open a version's files", { cause: error }),
            unopened("failed"),
          ),
        ),
      );
    },
  );

  return VersionSnapshots.of({ save, open });
});

export const layer = Layer.effect(VersionSnapshots, make);
