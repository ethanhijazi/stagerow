import { create } from "zustand";

/** Which opening of the dialog is on screen, so a slow create cannot act for a closed one. */
export const useCreateProjectDialog = create<{ readonly session: number | null }>(() => ({
  session: null,
}));

let sessions = 0;

export function openCreateProject() {
  sessions += 1;
  useCreateProjectDialog.setState({ session: sessions });
}

export function closeCreateProject() {
  useCreateProjectDialog.setState({ session: null });
}
