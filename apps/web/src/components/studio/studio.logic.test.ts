import { EMPTY_BOARD, assignModel, startRun } from "@t3tools/client-runtime/stagerow/engine";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { StagerowBoard } from "@t3tools/contracts/stagerow";
import { expect, it } from "vite-plus/test";

import { guideStep } from "./studio.logic";
import { fitView, freeSpot, keepInSight, noteRect, openingView, zoomAt } from "./whiteboard.logic";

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

it("frames the whiteboard so nothing on it gets lost", () => {
  const plan = { x: 0, y: 0, width: 1200, height: 400 };
  const far = noteRect({ x: -900, y: 1500, text: "Far away" });
  const desktop = { width: 1300, height: 800 };
  const phone = { width: 390, height: 440 };

  // A small plan opens whole and never larger than life; a big one opens readable, from its start.
  expect(openingView(plan, [], desktop)).toMatchObject({ scale: 1 });
  expect(openingView(plan, [], phone)).toMatchObject({ scale: 0.7, x: 12 });
  expect(openingView(plan, [far], desktop)).toEqual(openingView(plan, [], desktop));

  // Fitting leaves no note behind, on any screen.
  for (const screen of [desktop, phone]) {
    const view = fitView(plan, [far], screen);
    expect(view.x + far.x * view.scale).toBeGreaterThanOrEqual(0);
    expect(view.y + (far.y + far.height) * view.scale).toBeLessThanOrEqual(screen.height);
  }

  const view = zoomAt({ x: 40, y: 30, scale: 1 }, 1.5, { x: 240, y: 130 });
  expect([view.x + 200 * view.scale, view.y + 100 * view.scale]).toEqual([240, 130]);
  const lost = keepInSight({ x: 90_000, y: -90_000, scale: 1 }, plan, [], desktop);
  expect(lost.x).toBeLessThan(desktop.width);
  expect(lost.y + plan.height).toBeGreaterThan(0);

  // A new note lands beside the cards, not on them.
  const card = { x: 400, y: 200, width: 500, height: 400 };
  const spot = noteRect({ ...freeSpot({ x: 0, y: 0, ...desktop }, [card]), text: "" });
  expect(
    spot.x + spot.width <= card.x ||
      spot.x >= card.x + card.width ||
      spot.y + spot.height <= card.y ||
      spot.y >= card.y + card.height,
  ).toBe(true);
});
