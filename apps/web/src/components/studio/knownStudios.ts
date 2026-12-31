import type { UnmarkedAgentThreads } from "@t3tools/client-runtime/stagerow/agent-threads";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "../../rpc/atomRegistry";

const KNOWN_STUDIOS_KEY = "stagerow:known-studios:v1";
const UNMARKED_THREADS_KEY = "stagerow:unmarked-agent-threads:v1";

const strings = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The project's board file says it again after a reload.
  }
}

/** The projects that have a board. */
export const knownStudiosAtom = Atom.make<ReadonlySet<string>>(
  new Set(strings(read(KNOWN_STUDIOS_KEY))),
).pipe(Atom.keepAlive);

/**
 * What the boards say about threads from before studio threads had marked ids. Kept here only so
 * those chats do not flash up on every load; each browser reads it from the board files.
 */
export const unmarkedAgentThreadsAtom = Atom.make<UnmarkedAgentThreads>(
  new Map(
    Object.entries(read(UNMARKED_THREADS_KEY) ?? {}).map(([key, ids]) => [
      key,
      new Set(strings(ids)),
    ]),
  ),
).pipe(Atom.keepAlive);

/** Whether the project's board has been read, so it never needs reading again. */
export const isStudioRead = (studioKey: string) =>
  appAtomRegistry.get(unmarkedAgentThreadsAtom).has(studioKey);

/** Lists the project under Project in the sidebar from now on. */
export function rememberKnownStudio(studioKey: string) {
  const known = appAtomRegistry.get(knownStudiosAtom);
  if (known.has(studioKey)) return;
  const next = new Set([...known, studioKey]);
  appAtomRegistry.set(knownStudiosAtom, next);
  save(KNOWN_STUDIOS_KEY, [...next]);
}

export function rememberUnmarkedAgentThreads(studioKey: string, threadIds: ReadonlyArray<string>) {
  const next = new Map(appAtomRegistry.get(unmarkedAgentThreadsAtom));
  next.set(studioKey, new Set(threadIds));
  appAtomRegistry.set(unmarkedAgentThreadsAtom, next);
  save(UNMARKED_THREADS_KEY, Object.fromEntries([...next].map(([key, ids]) => [key, [...ids]])));
}
