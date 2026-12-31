import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";

import { rememberStudio, studioKey } from "./studios";

export function useOpenStudio() {
  const navigate = useNavigate();
  return ({ environmentId, projectId }: ScopedProjectRef) => {
    rememberStudio(studioKey({ environmentId, id: projectId }));
    return navigate({ to: "/studio", search: { env: environmentId, project: projectId } });
  };
}
