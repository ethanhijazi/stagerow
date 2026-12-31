#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- Standalone asset script, no Effect runtime needed.
// Draws every tracked Stagerow icon from the mark below, on any OS. Run: node scripts/export-stagerow-icons.ts
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import sharp from "sharp";

import {
  STAGEROW_BRAND,
  STAGEROW_MARK_PARTS,
  STAGEROW_MARK_PATH,
  STAGEROW_MARK_VIEWBOX,
} from "../apps/web/src/components/stagerowMarkPath.ts";
import { BRAND_ASSET_PATHS } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";
import { STAGEROW_WORDMARK } from "./lib/stagerow-wordmark.ts";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const assets = BRAND_ASSET_PATHS;

const MARK_BOX = STAGEROW_MARK_VIEWBOX;

/** The logo in its own colours, or in one colour where the tile already carries the brand. */
const mark = (color: string | null) =>
  color === null
    ? STAGEROW_MARK_PARTS.map(({ d, fill }) => `<path d="${d}" fill="${fill}"/>`).join("")
    : `<path d="${STAGEROW_MARK_PATH}" fill="${color}"/>`;

/** Only a release wears the full-colour logo, so the three apps stay easy to tell apart. */
const CHANNELS = {
  dev: { top: "#0891B2", bottom: "#0E5A75", mark: STAGEROW_BRAND.white },
  nightly: { top: STAGEROW_BRAND.violet, bottom: "#4C1D95", mark: STAGEROW_BRAND.white },
  prod: { top: "#131A29", bottom: STAGEROW_BRAND.base, mark: null },
} as const;
type Channel = keyof typeof CHANNELS;

/**
 * `inset` leaves the classic macOS safe area; everything else fills the canvas. `fill` is how much
 * of the tile the 24 grid covers.
 */
function iconSvg(channel: Channel, inset = 0, fill = 0.76): string {
  const { top, bottom, mark: color } = CHANNELS[channel];
  const body = 1024 - inset * 2;
  const size = body * fill;
  const scale = size / 24;
  const at = (1024 - size) / 2;
  const shadow = inset
    ? `<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-opacity=".3"/></filter>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>${shadow}</defs><rect x="${inset}" y="${inset}" width="${body}" height="${body}" rx="${body * 0.2256}" fill="url(#g)"${inset ? ' filter="url(#s)"' : ""}/><g transform="translate(${at} ${at}) scale(${scale})">${mark(color)}</g></svg>`;
}

const png = (svg: string, size: number) =>
  sharp(Buffer.from(svg), { density: 72 }).resize(size, size).png().toBuffer();

async function write(path: string, contents: Buffer | string) {
  await NodeFS.promises.writeFile(NodePath.join(root, path), contents);
}

async function ico(svg: string, sizes: ReadonlyArray<number>) {
  return encodePngIco(
    await Promise.all(sizes.map(async (size) => ({ size, contents: await png(svg, size) }))),
  );
}

async function exportChannel(
  channel: Channel,
  paths: {
    readonly ios: string;
    readonly mac: string;
    readonly universal: string;
    readonly windowsIco: string;
    readonly faviconIco: string;
    readonly web: ReadonlyArray<readonly [path: string, size: number]>;
    readonly project: string;
  },
) {
  const full = iconSvg(channel);
  const small = iconSvg(channel, 0, 0.98);
  await write(paths.ios, await png(full, 1024));
  await write(paths.universal, await png(full, 1024));
  await write(paths.mac, await png(iconSvg(channel, 100), 1024));
  await write(paths.windowsIco, await ico(full, WINDOWS_ICON_SIZES));
  await write(paths.faviconIco, await ico(small, [16, 32, 48]));
  for (const [path, size] of paths.web)
    await write(path, await png(size <= 48 ? small : full, size));
  // Icon Composer scales this 128-unit layer 8.5 times to fill the icon.
  await write(
    `${paths.project}/Assets/text.svg`,
    `<svg width="128" height="128" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g transform="translate(28 28) scale(3)">${mark(CHANNELS[channel].mark)}</g></svg>\n`,
  );
}

await exportChannel("dev", {
  ios: assets.developmentIosIconPng,
  mac: assets.developmentDesktopIconPng,
  universal: assets.developmentUniversalIconPng,
  windowsIco: assets.developmentWindowsIconIco,
  faviconIco: assets.developmentWebFaviconIco,
  project: assets.developmentIconComposerProject,
  web: [
    [assets.developmentWebFavicon16Png, 16],
    [assets.developmentWebFavicon32Png, 32],
    [assets.developmentWebAppleTouchIconPng, 180],
    [assets.developmentWebIcon192Png, 192],
    [assets.developmentWebIcon512Png, 512],
  ],
});
await exportChannel("nightly", {
  ios: assets.nightlyIosIconPng,
  mac: assets.nightlyMacIconPng,
  universal: assets.nightlyLinuxIconPng,
  windowsIco: assets.nightlyWindowsIconIco,
  faviconIco: assets.nightlyWebFaviconIco,
  project: assets.nightlyIconComposerProject,
  web: [
    [assets.nightlyWebFavicon16Png, 16],
    [assets.nightlyWebFavicon32Png, 32],
    [assets.nightlyWebAppleTouchIconPng, 180],
    [assets.nightlyWebIcon192Png, 192],
    [assets.nightlyWebIcon512Png, 512],
  ],
});
await exportChannel("prod", {
  ios: assets.productionIosIconPng,
  mac: assets.productionMacIconPng,
  universal: assets.productionLinuxIconPng,
  windowsIco: assets.productionWindowsIconIco,
  faviconIco: assets.productionWebFaviconIco,
  project: assets.productionIconComposerProject,
  web: [
    [assets.productionWebFavicon16Png, 16],
    [assets.productionWebFavicon32Png, 32],
    [assets.productionWebAppleTouchIconPng, 180],
    [assets.productionWebIcon192Png, 192],
    [assets.productionWebIcon512Png, 512],
  ],
});
await write("assets/prod/logo.svg", `${iconSvg("prod")}\n`);

// Loose logos for READMEs, slides and social images.
const markSvg = (color: string | null) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${MARK_BOX.width * 16}" height="${MARK_BOX.height * 16}" viewBox="${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.width} ${MARK_BOX.height}">${mark(color)}</svg>\n`;
await write("assets/brand/mark.svg", markSvg(null));
await write("assets/brand/mark-white.svg", markSvg(STAGEROW_BRAND.white));
await write("assets/brand/mark-dark.svg", markSvg(STAGEROW_BRAND.base));

// The mark stands as tall as the wordmark's t, and the g drops below it.
const wordScale = 0.2;
const wordX = 182;
const logoWidth = Math.ceil(wordX + STAGEROW_WORDMARK.width * wordScale + 4);
for (const [name, ink] of [
  ["logo-on-dark", STAGEROW_BRAND.white],
  ["logo-on-light", STAGEROW_BRAND.base],
] as const) {
  await write(
    `assets/brand/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${logoWidth}" height="200" viewBox="0 0 ${logoWidth} 200"><g transform="translate(4 18) scale(7.6) translate(-${MARK_BOX.x} -${MARK_BOX.y})">${mark(null)}</g><path transform="translate(${wordX} 151) scale(${wordScale})" d="${STAGEROW_WORDMARK.path}" fill="${ink}"/></svg>\n`,
  );
}

const publicIcons = [
  [assets.developmentWebFaviconIco, "favicon.ico"],
  [assets.developmentWebFavicon16Png, "favicon-16x16.png"],
  [assets.developmentWebFavicon32Png, "favicon-32x32.png"],
  [assets.developmentWebAppleTouchIconPng, "apple-touch-icon.png"],
  [assets.developmentWebIcon192Png, "icon-192x192.png"],
  [assets.developmentWebIcon512Png, "icon-512x512.png"],
] as const;
for (const [source, name] of publicIcons) {
  await NodeFS.promises.copyFile(
    NodePath.join(root, source),
    NodePath.join(root, "apps/web/public", name),
  );
}
