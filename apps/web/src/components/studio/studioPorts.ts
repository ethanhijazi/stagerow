import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type SendResult,
  type StagerowMessage,
  type StagerowPorts,
} from "@t3tools/client-runtime/stagerow/controller";
import {
  THREAD_RESULT_FIELDS,
  type ThreadResultSource,
} from "@t3tools/client-runtime/stagerow/thread-result";
import {
  type EnvironmentProject,
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  atomCommandFailureMessage,
  createEnvironmentRpcCommand,
  isAtomCommandOutcomeUnknown,
  isEnvironmentRpcUnavailable,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { ProjectWriteFileError } from "@t3tools/contracts/project";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Schema from "effect/Schema";

import { connectionAtomRuntime } from "../../connection/runtime";
import { randomUUID } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironmentProviders } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { environmentShell } from "../../state/shell";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { resolveCompatibleRuntimeMode } from "../chat/runtimeModeConfig";

const threadRead = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "stagerow:thread-read",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
});

export const fileRead = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "stagerow:file-read",
  tag: WS_METHODS.projectsReadFile,
});

const snapshotSave = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "stagerow:snapshot-save",
  tag: WS_METHODS.stagerowSaveSnapshot,
});

const QUIET = { reportFailure: false } as const;
const isWriteFileError = Schema.is(ProjectWriteFileError);

/** A thread whose agent has nothing left to do without someone acting. */
function isSettled(shell: EnvironmentThreadShell): boolean {
  return (
    shell.latestRun !== null &&
    !threadRuntimeIsActive(shell.runtime) &&
    !shell.hasPendingApprovals &&
    !shell.hasPendingUserInput &&
    !backgroundWorkHoldsCompletion(shell.pendingBackgroundTasks) &&
    // It goes on by itself when the provider's limit resets.
    shell.limitRecovery?.autoResume !== true
  );
}

function sendResult(result: AtomCommandResult<unknown, unknown>): SendResult {
  if (result._tag === "Success") return { ok: true };
  return {
    ok: false,
    retry:
      isAtomCommandOutcomeUnknown(result) ||
      isEnvironmentRpcUnavailable(squashAtomCommandFailure(result)),
    error: atomCommandFailureMessage(result),
  };
}

export function createStudioPorts(
  project: Pick<EnvironmentProject, "environmentId" | "id" | "title" | "workspaceRoot">,
): StagerowPorts {
  const { environmentId, workspaceRoot: cwd } = project;
  const shellAtom = (threadId: ThreadId) =>
    environmentThreadShells.threadShellAtom(scopeThreadRef(environmentId, threadId));
  const readShell = (threadId: ThreadId) => appAtomRegistry.get(shellAtom(threadId));
  const threadPhase: StagerowPorts["threadPhase"] = (threadId) => {
    if (appAtomRegistry.get(environmentShell.statusAtom(environmentId)) !== "live")
      return "unavailable";
    const shell = readShell(threadId);
    return shell === null ? "missing" : isSettled(shell) ? "settled" : "active";
  };
  const threadTurn = (threadId: ThreadId) => {
    const run = readShell(threadId)?.latestRun;
    return run ? `${run.runId}:${run.status}` : "";
  };
  /** Each provider supports its own access modes; the nearest one it has stands in. */
  const runtimeModeFor = (message: StagerowMessage): RuntimeMode =>
    resolveCompatibleRuntimeMode(
      message.runtimeMode,
      readEnvironmentProviders(environmentId)?.find(
        (provider) => provider.instanceId === message.modelSelection.instanceId,
      )?.supportedRuntimeModes,
    ).mode;
  const turn = (message: StagerowMessage) => ({
    threadId: message.threadId,
    commandId: message.commandId,
    message: {
      messageId: message.messageId,
      role: "user" as const,
      text: message.text,
      attachments: [],
    },
    modelSelection: message.modelSelection,
    runtimeMode: runtimeModeFor(message),
    interactionMode: "default" as const,
  });

  return {
    workspaceRoot: cwd,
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
    writeFile: async (relativePath, contents, expected) => {
      const result = await runAtomCommand(
        appAtomRegistry,
        projectEnvironment.writeFile,
        {
          environmentId,
          input: {
            cwd,
            relativePath,
            contents,
            ...(expected === null ? {} : { ifRevisions: [fileContentRevision(expected)] }),
          },
        },
        QUIET,
      );
      if (result._tag === "Success") return "written";
      const error = squashAtomCommandFailure(result);
      if (isWriteFileError(error) && error.failure === "changed_on_disk") return "changed";
      throw new Error(atomCommandFailureMessage(result));
    },
    launch: async (message) =>
      sendResult(
        await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.startTurn,
          {
            environmentId,
            input: {
              ...turn(message),
              bootstrap: {
                createThread: {
                  projectId: project.id,
                  title: message.title,
                  modelSelection: message.modelSelection,
                  runtimeMode: runtimeModeFor(message),
                  interactionMode: "default",
                  branch: null,
                  worktreePath: null,
                  createdAt: new Date().toISOString(),
                },
              },
            },
          },
          QUIET,
        ),
      ),
    send: async (message) =>
      sendResult(
        await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.startTurn,
          { environmentId, input: { ...turn(message), dispatchMode: "start" } },
          QUIET,
        ),
      ),
    threadPhase,
    threadTurn,
    threadError: (threadId) => readShell(threadId)?.runtime?.lastError ?? null,
    readThread: async (threadId): Promise<ThreadResultSource | null> => {
      const result = await runAtomCommand(
        appAtomRegistry,
        threadRead,
        {
          environmentId,
          input: { threadId, acceptPrunedOffWindowMessages: true, fields: THREAD_RESULT_FIELDS },
        },
        QUIET,
      );
      if (result._tag === "Success") return result.value;
      // Only a live thread list can say that a thread is gone rather than out of reach.
      const error = squashAtomCommandFailure(result);
      if (!isEnvironmentRpcUnavailable(error) && threadPhase(threadId) === "missing") return null;
      throw new Error(atomCommandFailureMessage(result));
    },
    watchThreads: (threadIds, onChange) => {
      const stamp = (threadId: ThreadId) => `${threadPhase(threadId)}:${threadTurn(threadId)}`;
      const seen = new Map(threadIds.map((threadId) => [threadId, stamp(threadId)]));
      // Shells change with every streamed token; only a phase or turn change matters here.
      const check = () => {
        let changed = false;
        for (const threadId of threadIds) {
          const next = stamp(threadId);
          if (seen.get(threadId) === next) continue;
          seen.set(threadId, next);
          changed = true;
        }
        if (changed) onChange();
      };
      const unsubscribes = [
        appAtomRegistry.subscribe(environmentShell.statusAtom(environmentId), check, {
          immediate: true,
        }),
        ...threadIds.map((threadId) =>
          appAtomRegistry.subscribe(shellAtom(threadId), check, { immediate: true }),
        ),
      ];
      return () => {
        for (const unsubscribe of unsubscribes) unsubscribe();
      };
    },
    saveSnapshot: async (version) => {
      const result = await runAtomCommand(
        appAtomRegistry,
        snapshotSave,
        { environmentId, input: { projectId: project.id, version } },
        QUIET,
      );
      if (result._tag === "Success") return result.value;
      if (isEnvironmentRpcUnavailable(squashAtomCommandFailure(result)))
        throw new Error(atomCommandFailureMessage(result));
      // Also what an older server says, which does not know how. The version itself still saves.
      return { saved: false, reason: "failed" };
    },
    newId: randomUUID,
    now: () => new Date().toISOString(),
  };
}
