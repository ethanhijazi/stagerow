#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- Standalone asset script, no Effect runtime needed.
// Draws every tracked Stagerow icon from the mark below, on any OS. Run: node scripts/export-stagerow-icons.ts
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import sharp from "sharp";

import { BRAND_ASSET_PATHS } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const assets = BRAND_ASSET_PATHS;

/** Three stages, each starting after the last. Same geometry as StagerowMark.tsx, on a 24 grid. */
const bars = (active: string, rest: string) =>
  [
    [2, 3, rest],
    [6.5, 9.6, active],
    [11, 16.2, rest],
  ]
    .map(
      ([x, y, fill]) => `<rect x="${x}" y="${y}" width="11" height="4.8" rx="1.5" fill="${fill}"/>`,
    )
    .join("");

const CHANNELS = {
  dev: { top: "#1f4f8f", bottom: "#12315c", active: "#ffc46b", rest: "#ffffff" },
  nightly: { top: "#3b2f7a", bottom: "#1c1642", active: "#ffc46b", rest: "#ffffff" },
  prod: { top: "#2a2b30", bottom: "#141519", active: "#ffb84d", rest: "#f4f4f6" },
} as const;
type Channel = keyof typeof CHANNELS;

/** `inset` leaves the classic macOS safe area; everything else fills the canvas. */
function iconSvg(channel: Channel, inset = 0): string {
  const { top, bottom, active, rest } = CHANNELS[channel];
  const body = 1024 - inset * 2;
  const mark = body * 0.68;
  const scale = mark / 24;
  const at = (1024 - mark) / 2;
  const shadow = inset
    ? `<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-opacity=".3"/></filter>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>${shadow}</defs><rect x="${inset}" y="${inset}" width="${body}" height="${body}" rx="${body * 0.2256}" fill="url(#g)"${inset ? ' filter="url(#s)"' : ""}/><g transform="translate(${at} ${at}) scale(${scale})">${bars(active, rest)}</g></svg>`;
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
  await write(paths.ios, await png(full, 1024));
  await write(paths.universal, await png(full, 1024));
  await write(paths.mac, await png(iconSvg(channel, 100), 1024));
  await write(paths.windowsIco, await ico(full, WINDOWS_ICON_SIZES));
  await write(paths.faviconIco, await ico(full, [16, 32, 48]));
  for (const [path, size] of paths.web) await write(path, await png(full, size));
  // Icon Composer scales this 128-unit layer 8.5 times to fill the icon.
  await write(
    `${paths.project}/Assets/text.svg`,
    `<svg width="128" height="128" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g transform="translate(28 28) scale(3)">${bars(CHANNELS[channel].active, CHANNELS[channel].rest)}</g></svg>\n`,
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
