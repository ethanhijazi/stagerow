import { CheckpointRef } from "@t3tools/contracts/baseSchemas";
import type { StagerowSnapshot, StagerowSnapshotInput } from "@t3tools/contracts/stagerow";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";

import * as CheckpointStore from "../checkpointing/CheckpointStore.ts";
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

/** @public */
export const make = Effect.gen(function* () {
  const checkpoints = yield* CheckpointStore.CheckpointStore;
  const vcsProcess = yield* VcsProcess.VcsProcess;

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

  return VersionSnapshots.of({ save });
});

export const layer = Layer.effect(VersionSnapshots, make);
