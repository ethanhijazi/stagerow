import { useSyncExternalStore } from "react";

const WALKTHROUGHS_KEY = "stagerow:walkthroughs:v1";

function readKeys(): ReadonlyArray<string> {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(WALKTHROUGHS_KEY) ?? "[]");
    return Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : [];
  } catch {
    return [];
  }
}

let open = readKeys();
const listeners = new Set<() => void>();

/** Shows or hides the guide over a project's studio, also after a reload. */
export function setWalkthrough(studioKey: string, shown: boolean) {
  if (open.includes(studioKey) === shown) return;
  open = shown ? [...open, studioKey] : open.filter((key) => key !== studioKey);
  try {
    localStorage.setItem(WALKTHROUGHS_KEY, JSON.stringify(open));
  } catch {
    // The guide still follows along in this window.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useWalkthrough = (studioKey: string): boolean =>
  useSyncExternalStore(subscribe, () => open.includes(studioKey));
