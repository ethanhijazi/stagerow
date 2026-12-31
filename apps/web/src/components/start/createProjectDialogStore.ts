import { create } from "zustand";

/** An example the user picked: a name for the project and the brief to start its plan with. */
export interface ProjectIdea {
  readonly name: string;
  readonly brief: string;
}

/** Which opening of the dialog is on screen, so a slow create cannot act for a closed one. */
export const useCreateProjectDialog = create<{
  readonly session: number | null;
  readonly idea: ProjectIdea | null;
}>(() => ({ session: null, idea: null }));

let sessions = 0;

function open(idea: ProjectIdea | null) {
  sessions += 1;
  useCreateProjectDialog.setState({ session: sessions, idea });
}

export const openCreateProject = () => open(null);
export const openCreateProjectFrom = (idea: ProjectIdea) => open(idea);

export function closeCreateProject() {
  useCreateProjectDialog.setState({ session: null });
}
