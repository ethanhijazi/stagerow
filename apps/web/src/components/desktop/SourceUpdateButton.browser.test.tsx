import type { DesktopBridge } from "@t3tools/contracts/ipc";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { act, render, stubGlobal } from "../../../test/render";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { SourceUpdatePill } from "./SourceUpdateButton";

function stubBridge(commit: string | null) {
  let announce: (commit: string | null) => void = () => {};
  const apply = vi.fn(() => new Promise<boolean>(() => {}));
  const bridge = {
    sourceUpdate: {
      getAvailable: async () => commit,
      onAvailable: (listener) => {
        announce = listener;
        return () => {};
      },
      apply,
    },
  } satisfies Partial<DesktopBridge>;
  return { apply, bridge, announce: (next: string | null) => act(() => announce(next)) };
}

const updateButton = () => page.getByRole("button", { name: "Update Stagerow" });

it("appears when an update arrives, and again after dismissing an older one", async () => {
  const { bridge, announce, apply } = stubBridge(null);
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using _screen = await render(<SourceUpdatePill running={0} />);
  await expect.element(updateButton()).not.toBeInTheDocument();
  await announce("a");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect.element(updateButton()).not.toBeInTheDocument();
  await announce("b");
  await updateButton().click();
  await expect.element(page.getByText("Closing to update…")).toBeVisible();
  expect(apply).toHaveBeenCalledOnce();
});

it("asks before interrupting running agents", async () => {
  const { bridge, apply } = stubBridge("a");
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using _screen = await render(
    <>
      <SourceUpdatePill running={2} />
      <ConfirmDialogHost />
    </>,
  );
  await updateButton().click();
  await expect.element(page.getByText("2 running threads will be interrupted.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.element(page.getByText("Update Stagerow now?")).not.toBeInTheDocument();
  expect(apply).not.toHaveBeenCalled();
  await updateButton().click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect.element(page.getByText("Closing to update…")).toBeVisible();
  expect(apply).toHaveBeenCalledOnce();
});
