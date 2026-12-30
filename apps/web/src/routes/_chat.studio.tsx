import { createFileRoute } from "@tanstack/react-router";

import { StudioPage, type StudioSearch } from "../components/studio/StudioPage";

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

export const Route = createFileRoute("/_chat/studio")({
  validateSearch: (raw: Record<string, unknown>): StudioSearch => ({
    env: text(raw.env),
    project: text(raw.project),
    view: raw.view === "plan" || raw.view === "staff" || raw.view === "run" ? raw.view : undefined,
    task: text(raw.task),
  }),
  component: StudioPage,
});
