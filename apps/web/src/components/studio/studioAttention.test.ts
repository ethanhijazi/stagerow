import {
  approveTask,
  assignModel,
  beginLaunch,
  EMPTY_BOARD,
  settleTask,
  startRun,
} from "@t3tools/client-runtime/stagerow/engine";
import { CommandId, MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  STAGEROW_FIRST_VERSION,
  type StagerowBoard,
  StagerowTaskId,
  stagerowOrchestratorThreadId,
  stagerowTaskThreadId,
} from "@t3tools/contracts/stagerow";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import { studioAttention } from "./studioAttention";

const NOW = "2026-01-01T00:00:00.000Z";
const LATER = "2026-01-01T01:00:00.000Z";
const run = (status: "completed" | "failed") => ({
  runId: RunId.make("run"),
  status,
  requestedAt: NOW,
  startedAt: NOW,
  completedAt: NOW,
  assistantMessageId: null,
});
const art = StagerowTaskId.make("art");
const artThread = stagerowTaskThreadId("art");
const messageId = MessageId.make("message");

it("surfaces what a hidden chat waits on, until the user has seen it", () => {
  const failed = makeThreadFixture({ id: artThread, title: "Art", latestRun: run("failed") });
  const done = makeThreadFixture({ id: artThread, latestRun: run("completed") });
  const planner = makeThreadFixture({
    id: stagerowOrchestratorThreadId("new"),
    latestRun: run("completed"),
  });
  const asking = { ...done, title: "Art", hasPendingUserInput: true };

  // Finished work is the board's business, not the sidebar's.
  expect(studioAttention([done], null)).toBeNull();
  expect(studioAttention([failed], null)).toEqual({
    kind: "failed",
    title: "Art",
    open: { threadId: artThread },
  });
  expect(studioAttention([{ ...failed, lastVisitedAt: LATER }], null)).toBeNull();
  expect(studioAttention([planner], null)?.kind).toBe("reply");
  expect(studioAttention([{ ...planner, lastVisitedAt: LATER }], null)).toBeNull();
  expect(studioAttention([planner, failed, asking], null)?.kind).toBe("answer");
});

it("surfaces a gate and a failure only the board knows, and opens the task", () => {
  const board = (outcome: string | null) =>
    [
      assignModel([art], { instanceId: ProviderInstanceId.make("codex"), model: "gpt" }),
      startRun({ runId: "run", now: NOW }),
      beginLaunch(art, {
        runId: "run",
        now: NOW,
        threadId: artThread,
        commandId: CommandId.make("command"),
        messageId,
        prompt: "",
      }),
      settleTask(art, messageId, { error: outcome, files: [], usage: null }, NOW),
    ].reduce<StagerowBoard>((current, change) => change(current), {
      ...EMPTY_BOARD,
      plan: {
        title: "Game",
        summary: "",
        tasks: [
          {
            id: art,
            title: "Art",
            department: "Art",
            description: "Draw it",
            deliverables: [],
            dependsOn: [],
            approvalGate: true,
          },
        ],
      },
    });
  const open = { view: "run", task: art };
  expect(studioAttention([], board(null))).toEqual({ kind: "approval", title: "Art", open });
  expect(studioAttention([], board("Blocked"))).toEqual({ kind: "failed", title: "Art", open });
  expect(studioAttention([], approveTask(art, messageId, LATER)(board(null)))).toBeNull();
  const asking = { ...makeThreadFixture({ id: artThread }), hasPendingApprovals: true };
  expect(studioAttention([asking], board(null))).toMatchObject({ kind: "answer", open });
  // The next version leaves an earlier one's failures behind.
  const failed = makeThreadFixture({ id: artThread, createdAt: NOW, latestRun: run("failed") });
  const next = { ...STAGEROW_FIRST_VERSION, number: 2, startedAt: LATER };
  expect(studioAttention([failed], EMPTY_BOARD)?.kind).toBe("failed");
  expect(studioAttention([failed], { ...EMPTY_BOARD, versions: [next] })).toBeNull();
});
