import { useEffect } from "react";

import { useProjects } from "../../state/entities";
import { refreshStudios, resumeOpenRuns } from "./studios";

/** Keeps open runs going on every page, and after a reload. */
export function StudioRunner() {
  const projects = useProjects();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the dispatchers of runs left open once their projects arrive
  useEffect(() => resumeOpenRuns(projects), [projects]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rereads boards on window focus, a browser event
  useEffect(() => {
    window.addEventListener("focus", refreshStudios);
    return () => window.removeEventListener("focus", refreshStudios);
  }, []);
  return null;
}
