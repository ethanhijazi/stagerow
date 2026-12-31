import { useSyncExternalStore } from "react";

const KNOWN_STUDIOS_KEY = "stagerow:known-studios:v1";

function readKeys(): ReadonlySet<string> {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(KNOWN_STUDIOS_KEY) ?? "[]");
    return new Set(Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : []);
  } catch {
    return new Set();
  }
}

let known = readKeys();
const listeners = new Set<() => void>();

export const isKnownStudio = (studioKey: string) => known.has(studioKey);

/** Lists the project under Project in the sidebar from now on. */
export function rememberKnownStudio(studioKey: string) {
  if (known.has(studioKey)) return;
  known = new Set([...known, studioKey]);
  try {
    localStorage.setItem(KNOWN_STUDIOS_KEY, JSON.stringify([...known]));
  } catch {
    // Its board file lists it again after a reload.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useKnownStudios = (): ReadonlySet<string> =>
  useSyncExternalStore(subscribe, () => known);
