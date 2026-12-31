import { EMPTY_BOARD, assignModel, startRun } from "@t3tools/client-runtime/stagerow/engine";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { expect, it } from "vite-plus/test";

import { guideStep } from "./studio.logic";

it("reads the walkthrough's step off the board, so it survives a reload", () => {
  const at = (
    view: "plan" | "staff" | "run",
    board: StagerowBoard,
    more: { briefing?: boolean; noAgent?: boolean; version?: number } = {},
  ) => guideStep({ view, board, briefing: false, version: 1, noAgent: false, ...more });
  const planned: StagerowBoard = {
    ...EMPTY_BOARD,
    plan: {
      title: "Game",
      tasks: [
        {
          id: "art",
          title: "Art",
          department: "Art",
          description: "Draw it",
          dependsOn: [],
          approvalGate: false,
        },
      ],
    } as unknown as StagerowBoard["plan"],
  };
  const staffed = assignModel(["art"], {
    instanceId: ProviderInstanceId.make("codex"),
    model: "gpt",
  })(planned);
  const running = startRun({ runId: "run", now: "2026-01-01T00:00:00.000Z" })(staffed);

  expect(at("plan", EMPTY_BOARD, { briefing: true })).toBe("describe");
  expect(at("plan", planned, { briefing: true, version: 2 })).toBe("change");
  expect(at("plan", EMPTY_BOARD, { briefing: true, noAgent: true })).toBe("connect");
  expect(at("plan", EMPTY_BOARD)).toBe("planning");
  expect(at("plan", planned)).toBe("review");
  expect(at("staff", planned)).toBe("staff");
  expect(at("run", planned)).toBe("unstaffed");
  expect(at("run", staffed)).toBe("ready");
  // An agent that signs out does not hide a run that is going.
  expect(at("run", running, { noAgent: true })).toBe("running");
});
