import type { ProjectEntry } from "@t3tools/contracts/project";

/** A web page in the project. */
export interface OutputPage {
  readonly path: string;
  /** False when it only works once a build step or a web server has prepared it. */
  readonly opens: boolean;
}

export interface StudioOutputs {
  /** What the team reported and is still there, in the order it was reported. */
  readonly files: ReadonlyArray<string>;
  /** The one to show first comes first. */
  readonly pages: ReadonlyArray<OutputPage>;
  /** Web code without any page of its own, such as a server that makes them. */
  readonly needsServer: boolean;
}

export interface OutputPorts {
  /** Null when there is no such folder. */
  readonly listDirectory: (path: string) => Promise<ReadonlyArray<ProjectEntry> | null>;
  /** Null when there is no such file. */
  readonly readFile: (path: string) => Promise<string | null>;
}

const MAX_FOLDERS = 60;
const MAX_PAGES = 40;
const BUILT_FOLDERS = new Set(["dist", "build", "out", "public", "www", "site", "_site", "docs"]);
/** Pages that tools write about the project, not pages of it. */
const TOOL_FOLDERS = /(^|\/)(node_modules|coverage|playwright-report|test-results)\//;
const WEB_PACKAGE =
  /"(?:vite|next|nuxt|astro|gatsby|parcel|webpack|react-scripts|express|fastify|koa|hono|svelte|vue|react|solid-js|@angular\/core|@remix-run\/[a-z-]+|@sveltejs\/kit)"\s*:/;

export const isWebPagePath = (path: string) => /\.html?$/i.test(path);

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function foldersAbove(path: string): ReadonlyArray<string> {
  const folders: string[] = [];
  for (let folder = folderOf(path); folder !== ""; folder = folderOf(folder)) folders.push(folder);
  return folders;
}

/**
 * Whether a page works when its folder is served as it is. Source files a bundler compiles, blanks
 * a template engine fills in, and addresses that start at a site's root all need more than that.
 */
export function pageOpensByItself(html: string): boolean {
  const markup = html.replace(/<!--[\s\S]*?-->/g, "");
  if (/%PUBLIC_URL%|<%[=-]|\{%\s*\w/.test(markup)) return false;
  for (const [tag] of markup.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const link = /^<link/i.test(tag);
    if (link && !/\brel\s*=\s*["']?(?:stylesheet|modulepreload)\b/i.test(tag)) continue;
    const match = /\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const address = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
    if (/^\/(?!\/)/.test(address)) return false;
    if (/\.(?:tsx?|jsx|vue|svelte|scss|sass|less)(?:[?#]|$)/i.test(address)) return false;
  }
  return true;
}

const byMainFirst = (a: OutputPage, b: OutputPage) => {
  const rank = ({ path, opens }: OutputPage) => [
    opens ? 0 : 1,
    /^index\.html?$/i.test(nameOf(path)) ? 0 : 1,
    path.split("/").length,
  ];
  const [left, right] = [rank(a), rank(b)];
  const differs = left.findIndex((value, index) => value !== right[index]);
  return differs === -1 ? a.path.localeCompare(b.path) : left[differs]! - right[differs]!;
};

/**
 * Looks for what the team made: the files it reported, and the pages among them and in the folders
 * where build tools leave theirs. Those are often ignored by Git and in nobody's report.
 */
export async function findOutputs(
  reported: ReadonlyArray<string>,
  ports: OutputPorts,
): Promise<StudioOutputs> {
  const found = new Map<string, ProjectEntry["kind"]>();
  const list = async (folders: ReadonlyArray<string>) => {
    const listings = await Promise.all(folders.map(ports.listDirectory));
    for (const { path, kind } of listings.flatMap((entries) => entries ?? []))
      found.set(path, kind);
  };
  const folders = [...new Set(["", ...reported.flatMap(foldersAbove)])]
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))
    .slice(0, MAX_FOLDERS);
  await list(folders);
  const isFile = (path: string) => found.get(path) === "file";
  const files = [...new Set(reported)].filter(isFile);
  const built = [...found]
    .filter(([path, kind]) => kind === "directory" && BUILT_FOLDERS.has(nameOf(path)))
    .map(([path]) => path);
  await list(built.filter((path) => !folders.includes(path)).slice(0, MAX_FOLDERS));

  const candidates = new Set([
    ...files.filter(isWebPagePath),
    ...[...folders, ...built].map((folder) => (folder === "" ? "" : `${folder}/`) + "index.html"),
  ]);
  const pages = await Promise.all(
    [...candidates]
      .filter((path) => isFile(path) && !TOOL_FOLDERS.test(path))
      .slice(0, MAX_PAGES)
      .map(async (path) => {
        // One that cannot be read as text is left for the browser to judge.
        const html = await ports.readFile(path).catch(() => null);
        return { path, opens: html === null || pageOpensByItself(html) };
      }),
  );

  let needsServer = false;
  if (pages.length === 0) {
    const manifests = folders
      .map((folder) => (folder === "" ? "" : `${folder}/`) + "package.json")
      .filter(isFile)
      .slice(0, 5);
    const texts = await Promise.all(
      manifests.map((path) => ports.readFile(path).catch(() => null)),
    );
    needsServer = texts.some((text) => text !== null && WEB_PACKAGE.test(text));
  }
  return { files, pages: [...pages].sort(byMainFirst), needsServer };
}
