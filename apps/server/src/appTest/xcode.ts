import type { AppTestPlatform, AppTestProject } from "@t3tools/contracts/appTest";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** What a project's own text says it runs on. Never runs the project, as asking Xcode would. */
export function platformsIn(
  kind: AppTestProject["kind"],
  text: string,
): ReadonlyArray<AppTestPlatform> {
  const [ios, macos] =
    kind === "package"
      ? [/\.iOS(?:Application)?\(/, /\.macOS\(/]
      : [
          /iphoneos|iphonesimulator|IPHONEOS_DEPLOYMENT_TARGET/,
          /SDKROOT = macosx|SUPPORTED_PLATFORMS = "[^"]*macosx|MACOSX_DEPLOYMENT_TARGET/,
        ];
  return [
    ...(ios.test(text) ? (["ios"] as const) : []),
    ...(macos.test(text) ? (["macos"] as const) : []),
  ];
}

/** A package of libraries alone has nothing to open. */
export const isAppPackage = (manifest: string) =>
  /\.(?:executableTarget|iOSApplication)\(/.test(manifest);

const SchemeList = Schema.Struct({ schemes: Schema.optional(Schema.Array(Schema.String)) });
const decodeSchemes = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      project: Schema.optional(SchemeList),
      workspace: Schema.optional(SchemeList),
    }),
  ),
);

/** xcodebuild prints notes around its JSON. */
const jsonIn = (output: string, open: "{" | "[") => {
  const close = open === "{" ? "}" : "]";
  const start = output.startsWith(open) ? 0 : output.indexOf(`\n${open}`);
  const end = output.lastIndexOf(close);
  return start === -1 || end === -1 ? "" : output.slice(start, end + 1);
};

/** Schemes worth trying, the one named like the project first. */
export function schemesIn(output: string, projectName: string): ReadonlyArray<string> {
  const listed = Option.getOrNull(decodeSchemes(jsonIn(output, "{")));
  return (listed?.workspace?.schemes ?? listed?.project?.schemes ?? [])
    .filter((scheme) => !/^Pods-|Tests$/.test(scheme))
    .toSorted((a, b) => Number(b === projectName) - Number(a === projectName));
}

const decodeSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        target: Schema.optional(Schema.String),
        buildSettings: Schema.Record(Schema.String, Schema.String),
      }),
    ),
  ),
);

export interface AppTarget {
  readonly name: string;
  readonly platforms: ReadonlyArray<AppTestPlatform>;
  readonly bundleId: string;
  readonly productPath: string;
  readonly ipadOnly: boolean;
}

/** The app a scheme builds. A command-line program counts only for a package, which makes no `.app`. */
export function appTargetIn(output: string, kind: AppTestProject["kind"]): AppTarget | null {
  const targets = Option.getOrElse(decodeSettings(jsonIn(output, "[")), () => []);
  const types = [
    "com.apple.product-type.application",
    ...(kind === "package" ? ["com.apple.product-type.tool"] : []),
  ];
  for (const type of types)
    for (const { target, buildSettings: settings } of targets) {
      const supported = (settings.SUPPORTED_PLATFORMS ?? "").split(" ");
      const platforms: ReadonlyArray<AppTestPlatform> = [
        ...(supported.includes("iphonesimulator") ? (["ios"] as const) : []),
        ...(supported.includes("macosx") ? (["macos"] as const) : []),
      ];
      if (settings.PRODUCT_TYPE !== type || platforms.length === 0) continue;
      return {
        name: settings.PRODUCT_NAME ?? target ?? "",
        platforms,
        bundleId: settings.PRODUCT_BUNDLE_IDENTIFIER ?? "",
        productPath: `${settings.TARGET_BUILD_DIR ?? ""}/${settings.FULL_PRODUCT_NAME ?? ""}`,
        ipadOnly: settings.TARGETED_DEVICE_FAMILY === "2",
      };
    }
  return null;
}

const decodeSimulators = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      devices: Schema.Record(
        Schema.String,
        Schema.Array(
          Schema.Struct({ udid: Schema.String, name: Schema.String, state: Schema.String }),
        ),
      ),
    }),
  ),
);

export interface Simulator {
  readonly id: string;
  readonly name: string;
  readonly booted: boolean;
}

/** iPhones and iPads, newest iOS first. */
export function simulatorsIn(output: string): ReadonlyArray<Simulator> {
  const listed = Option.getOrNull(decodeSimulators(output));
  return Object.entries(listed?.devices ?? {})
    .flatMap(([runtime, devices]) => {
      const version = /SimRuntime\.iOS-(\d+)(?:-(\d+))?/.exec(runtime);
      return version === null
        ? []
        : [{ order: Number(version[1]) * 100 + Number(version[2] ?? 0), devices }];
    })
    .toSorted((a, b) => b.order - a.order)
    .flatMap(({ devices }) =>
      devices.map(({ udid, name, state }) => ({ id: udid, name, booted: state === "Booted" })),
    );
}

/** One already on is quickest; otherwise the first of the newest iOS. */
export function pickSimulator(
  simulators: ReadonlyArray<Simulator>,
  ipadOnly: boolean,
): Simulator | null {
  const kind = ipadOnly ? "iPad" : "iPhone";
  const fitting = simulators.filter(({ name }) => name.startsWith(kind));
  const candidates = fitting.length > 0 || ipadOnly ? fitting : simulators;
  return candidates.find(({ booted }) => booted) ?? candidates[0] ?? null;
}

const MAX_ERRORS = 20;
const TAIL_LINES = 30;
const MAX_OUTPUT = 6_000;

/** Collects a build's errors as it prints, so a long build is never held in memory. */
export function buildLog(root: string) {
  const decoder = new TextDecoder();
  const errors = new Set<string>();
  let tail: string[] = [];
  let partial = "";
  const line = (raw: string) => {
    const text = raw.trimEnd().replaceAll(`${root}/`, "").slice(0, 1_000);
    if (text === "") return;
    if (/(?:^|\s)(?:fatal )?error: /.test(text) && errors.size < MAX_ERRORS) errors.add(text);
    tail = [...tail, text].slice(-TAIL_LINES);
  };
  return {
    write: (chunk: Uint8Array) => {
      const lines = (partial + decoder.decode(chunk, { stream: true })).split("\n");
      partial = (lines.pop() ?? "").slice(-10_000);
      lines.forEach(line);
    },
    /** The errors when there are any, else the end of the output. */
    excerpt: (stderr: string) => {
      line(partial);
      partial = "";
      stderr.split("\n").forEach(line);
      return (errors.size > 0 ? [...errors] : tail).join("\n").slice(0, MAX_OUTPUT);
    },
  };
}
