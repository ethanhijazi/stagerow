// The route reads these at startup. Importing them from StudioPage would load the whole page then too.
export const STUDIO_VIEWS = ["plan", "staff", "run", "test"] as const;
export type StudioView = (typeof STUDIO_VIEWS)[number];

export interface StudioSearch {
  readonly env?: string | undefined;
  readonly project?: string | undefined;
  readonly view?: StudioView | undefined;
  readonly task?: string | undefined;
  /** The web page the Test view shows, by its path in the project. */
  readonly page?: string | undefined;
  /** A finished version to look back at. Left out for the one being worked on. */
  readonly version?: number | undefined;
}
