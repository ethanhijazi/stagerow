import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";

import type { StudioSearch } from "./studioSearch";
import { rememberStudio, studioKey } from "./studios";

export function useOpenStudio() {
  const navigate = useNavigate();
  return (
    { environmentId, projectId }: ScopedProjectRef,
    at: Pick<StudioSearch, "view" | "task"> = {},
  ) => {
    rememberStudio(studioKey({ environmentId, id: projectId }));
    return navigate({ to: "/studio", search: { env: environmentId, project: projectId, ...at } });
  };
}
