import { type StagerowNote, StagerowNotes } from "@t3tools/contracts/stagerow";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

type Notes = ReadonlyArray<StagerowNote>;

/** May be replayed on newer notes, so it does nothing where its note is gone. */
export type NotesChange = (notes: Notes) => Notes;

export interface NotesState {
  /** `unreadable` files are never written over. */
  readonly phase: "loading" | "ready" | "unreadable";
  readonly notes: Notes;
  /** Why the newest changes are not saved yet. They are tried again. */
  readonly error: string | null;
}

/** Long enough that a word is one save, short enough that nobody closes the app before it. */
const SAVE_MS = 400;
const RETRY_MS = 4_000;
const MAX_CONFLICTS = 8;

const decodeNotes = Schema.decodeUnknownOption(Schema.fromJsonString(StagerowNotes));
const encodeNotes = Schema.encodeSync(StagerowNotes);

/** The notes in a notes file, or null when the file cannot be read. */
export const parseNotes = (contents: string): Notes | null =>
  Option.getOrNull(decodeNotes(contents))?.notes ?? null;

export const addNote =
  (note: StagerowNote): NotesChange =>
  (notes) =>
    notes.some(({ id }) => id === note.id) ? notes : [...notes, note];

export const removeNote =
  (noteId: string): NotesChange =>
  (notes) =>
    notes.some(({ id }) => id === noteId) ? notes.filter(({ id }) => id !== noteId) : notes;

export const editNote =
  (
    noteId: string,
    change: Partial<Pick<StagerowNote, "x" | "y" | "text" | "color" | "shared">>,
  ): NotesChange =>
  (notes) =>
    notes.some(({ id }) => id === noteId)
      ? notes.map((note) => (note.id === noteId ? { ...note, ...change } : note))
      : notes;

/** What the orchestrator is given: shared notes alone, each with the version it was written in. */
export const sharedNotes = (
  versions: ReadonlyArray<{ readonly version: number; readonly notes: Notes }>,
): ReadonlyArray<string> =>
  versions.flatMap(({ version, notes }) =>
    notes
      .filter(({ shared, text }) => shared && text.trim() !== "")
      .map(({ text }) => `(Version ${version}) ${text.trim()}`),
  );

/**
 * One notes file. Changes show at once and are saved together a moment later; they stay queued, and
 * are replayed on whatever another window wrote, until they are saved.
 */
export function createStagerowNotes(
  ports: {
    readonly readFile: (path: string) => Promise<string | null>;
    readonly writeFile: (
      path: string,
      contents: string,
      expected: string | null,
    ) => Promise<"written" | "changed">;
  },
  path: string,
  events: {
    readonly onChange: () => void;
    /** What the orchestrator may read is different now. Tried again when it rejects. */
    readonly onShared: () => Promise<unknown>;
  },
) {
  let confirmed: { readonly notes: Notes; readonly contents: string | null } = {
    notes: [],
    contents: null,
  };
  let phase: NotesState["phase"] = "loading";
  let pending: ReadonlyArray<NotesChange> = [];
  let error: string | null = null;
  let sharedIsOld = false;
  let state: NotesState = { phase, notes: [], error };
  let work: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const publish = () => {
    const notes = pending.reduce((current, change) => change(current), confirmed.notes);
    if (state.phase === phase && state.notes === notes && state.error === error) return;
    state = { phase, notes, error };
    if (!disposed) events.onChange();
  };

  const read = async () => {
    const contents = await ports.readFile(path);
    if (phase !== "loading" && contents === confirmed.contents) return;
    const notes = contents === null ? [] : parseNotes(contents);
    phase = notes === null ? "unreadable" : "ready";
    confirmed = { notes: notes ?? [], contents };
  };

  const saveOnce = async () => {
    if (phase === "loading") await read();
    for (let conflicts = 0; pending.length > 0;) {
      if (phase === "unreadable") throw new Error(`${path} can't be read.`);
      const batch = pending.length;
      const notes = pending.reduce((current, change) => change(current), confirmed.notes);
      if (notes !== confirmed.notes) {
        const contents = `${JSON.stringify(encodeNotes({ version: 1, notes }), null, 2)}\n`;
        if ((await ports.writeFile(path, contents, confirmed.contents)) === "changed") {
          conflicts += 1;
          if (conflicts === MAX_CONFLICTS)
            throw new Error("The notes kept changing while they were being saved.");
          await read();
          continue;
        }
        const told = (list: Notes) => JSON.stringify(sharedNotes([{ version: 0, notes: list }]));
        sharedIsOld ||= told(confirmed.notes) !== told(notes);
        confirmed = { notes, contents };
      }
      pending = pending.slice(batch);
    }
    if (sharedIsOld) {
      await events.onShared();
      sharedIsOld = false;
    }
  };

  const saveLater = (delay: number) => {
    if (timer !== null) return;
    // oxlint-disable-next-line effecttsgo/global-timers -- plain promises at the app edge; it ends with the save
    timer = setTimeout(() => {
      timer = null;
      void save().catch(() => undefined);
    }, delay);
  };

  /** Saves what is queued now. Rejects when it could not, and goes on trying. */
  const save = (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const saved = work.then(async () => {
      try {
        await saveOnce();
        error = null;
      } catch (cause) {
        error = cause instanceof Error && cause.message !== "" ? cause.message : String(cause);
        if (!disposed) saveLater(RETRY_MS);
        throw cause;
      } finally {
        publish();
      }
    });
    work = saved.catch(() => undefined);
    return saved;
  };

  return {
    getState: () => state,
    change: (next: NotesChange) => {
      if (phase === "unreadable") return;
      pending = [...pending, next];
      publish();
      saveLater(SAVE_MS);
    },
    save,
    /** Rereads the file, which another window or device may have changed. */
    refresh: (): Promise<void> => {
      const done = work.then(read).then(publish);
      work = done.catch(() => undefined);
      return done;
    },
    /** Saves what is left without telling anyone. */
    dispose: () => {
      disposed = true;
      if (pending.length > 0) void save().catch(() => undefined);
      else if (timer !== null) clearTimeout(timer);
    },
  };
}
