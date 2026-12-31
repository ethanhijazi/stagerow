import type { StagerowState } from "@t3tools/client-runtime/stagerow/controller";
import { workspacePaths } from "@t3tools/client-runtime/stagerow/manifest";
import { findOutputs, type StudioOutputs } from "@t3tools/client-runtime/stagerow/outputs";
import {
  atomCommandFailureMessage,
  createEnvironmentRpcCommand,
  isEnvironmentRpcUnavailable,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { useState } from "react";

import { connectionAtomRuntime } from "../../connection/runtime";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { type EnvironmentQueryView, useEnvironmentQuery } from "../../state/query";
import { fileRead } from "./studioPorts";

const directoryList = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "stagerow:list-directory",
  tag: WS_METHODS.projectsListEntries,
});

const QUIET = { reportFailure: false } as const;

const lookFor = (environmentId: EnvironmentId, cwd: string, reported: ReadonlyArray<string>) =>
  findOutputs(reported, {
    listDirectory: async (directoryPath) => {
      const result = await runAtomCommand(
        appAtomRegistry,
        directoryList,
        { environmentId, input: { cwd, directoryPath } },
        QUIET,
      );
      if (result._tag === "Success") return result.value.entries;
      // A reported folder can be gone; the project's own cannot.
      if (directoryPath === "" || isEnvironmentRpcUnavailable(squashAtomCommandFailure(result)))
        throw new Error(atomCommandFailureMessage(result));
      return null;
    },
    readFile: async (relativePath) => {
      const result = await runAtomCommand(
        appAtomRegistry,
        fileRead,
        { environmentId, input: { cwd, relativePath, allowMissing: true } },
        QUIET,
      );
      if (result._tag === "Failure") throw new Error(atomCommandFailureMessage(result));
      return result.value.exists === false ? null : result.value.contents;
    },
  });

class StudioOutputsError extends Schema.TaggedError<StudioOutputsError>()("StudioOutputsError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

// Dropped when nothing shows it, so coming back to a view looks at the folder again.
const outputsAtom = Atom.family((key: string) => {
  const [environmentId, cwd, reported] = JSON.parse(key) as readonly [
    EnvironmentId,
    string,
    ReadonlyArray<string>,
  ];
  return Atom.make(
    Effect.tryPromise({
      try: () => lookFor(environmentId, cwd, reported),
      catch: (cause) =>
        new StudioOutputsError({ detail: cause instanceof Error ? cause.message : String(cause) }),
    }),
  ).pipe(Atom.withLabel(`studio-outputs:${cwd}`));
});

/** Which of `reported` is there, and the pages to open. Null `reported` looks for nothing. */
export function useStudioOutputs(
  { environmentId, workspaceRoot }: { environmentId: EnvironmentId; workspaceRoot: string },
  reported: ReadonlyArray<string> | null,
  /** Looks again when it changes. */
  revision = "",
): EnvironmentQueryView<StudioOutputs> {
  const query = useEnvironmentQuery(
    reported === null
      ? null
      : outputsAtom(JSON.stringify([environmentId, workspaceRoot, reported, revision])),
  );
  // What was found stays on screen while a new look is under way.
  const [shown, setShown] = useState(query.data);
  if (query.data !== null && query.data !== shown) setShown(query.data);
  return { ...query, data: query.data ?? shown };
}

/** Everything the team said it made, over all of the project's plans. */
export function reportedPaths(
  { board, manifest }: Pick<StagerowState, "board" | "manifest">,
  workspaceRoot: string,
) {
  return workspacePaths(
    [
      ...(manifest?.tasks ?? []).flatMap((entry) => [...entry.files, ...entry.assets]),
      ...Object.values(board.run?.tasks ?? {}).flatMap((run) => run.files),
    ],
    workspaceRoot,
  );
}
