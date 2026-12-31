import { createFileRoute } from "@tanstack/react-router";

import { StudioPage } from "../components/studio/StudioPage";
import { STUDIO_VIEWS, type StudioSearch } from "../components/studio/studioSearch";

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

export const Route = createFileRoute("/_chat/studio")({
  validateSearch: (raw: Record<string, unknown>): StudioSearch => ({
    env: text(raw.env),
    project: text(raw.project),
    view: STUDIO_VIEWS.find((view) => view === raw.view),
    task: text(raw.task),
    page: text(raw.page),
    version:
      typeof raw.version === "number" && Number.isInteger(raw.version) ? raw.version : undefined,
  }),
  component: StudioPage,
});
