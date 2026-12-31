import { page, userEvent } from "vite-plus/test/browser";
import { expect, it } from "vite-plus/test";
import { useEffect } from "react";

import "~/index.css";

import { render } from "../../../test/render";
import { SidebarProvider, SidebarTrigger, useSidebar } from "./sidebar";

function SidebarLayoutProbe() {
  return <p>{useSidebar().isMobile ? "Narrow layout" : "Wide layout"}</p>;
}

it("restores collapsed and expanded desktop state after remounting", async () => {
  await page.viewport(1280, 800);
  const storageKey = "sidebar_persistence_test";
  localStorage.removeItem(storageKey);
  const layout = () => (
    <SidebarProvider storageKey={storageKey}>
      <SidebarTrigger />
    </SidebarProvider>
  );
  {
    await using screen = await render(layout(), { router: false /* no routes involved */ });
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(trigger);
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  }
  {
    await using screen = await render(layout(), { router: false /* no routes involved */ });
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(trigger);
  }
  await using screen = await render(layout(), { router: false /* no routes involved */ });
  await expect
    .element(screen.getByRole("button", { name: "Toggle Sidebar" }))
    .toHaveAttribute("aria-pressed", "true");
  localStorage.removeItem(storageKey);
});

it("does not reopen the narrow sidebar after the window was widened", async () => {
  await page.viewport(504, 892);
  await using screen = await render(
    <SidebarProvider>
      <SidebarTrigger />
      <SidebarLayoutProbe />
    </SidebarProvider>,
    { router: false /* no routes involved */ },
  );
  const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
  await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(trigger);
  await expect.element(trigger).toHaveAttribute("aria-pressed", "true");

  await page.viewport(1440, 900);
  await expect.element(screen.getByText("Wide layout")).toBeVisible();
  await page.viewport(504, 892);
  await expect.element(screen.getByText("Narrow layout")).toBeVisible();
  await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
});

function HidingPage() {
  const { hideWhileShown } = useSidebar();
  useEffect(() => hideWhileShown(), [hideWhileShown]);
  return null;
}

it("stays hidden between pages that hide it, then returns without changing the saved choice", async () => {
  await page.viewport(1280, 800);
  const storageKey = "sidebar_hidden_test";
  localStorage.removeItem(storageKey);
  const layout = (hidingPage: string | null) => (
    <SidebarProvider storageKey={storageKey}>
      <SidebarTrigger />
      {hidingPage === null ? null : <HidingPage key={hidingPage} />}
    </SidebarProvider>
  );
  await using screen = await render(layout("start"), { router: false /* no routes involved */ });
  const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
  await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  await screen.rerender(layout("studio"));
  await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  expect(localStorage.getItem(storageKey)).toBeNull();
  await screen.rerender(layout(null));
  await expect.element(trigger).toHaveAttribute("aria-pressed", "true");
});
