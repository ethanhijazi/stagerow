// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect has no X.509 parser.
import * as NodeCrypto from "node:crypto";

import type {
  AppTestFailureStep,
  AppTestPhone,
  AppTestPlatform,
  AppTestProject,
} from "@t3tools/contracts/appTest";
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
  /** The Apple team the project itself signs with, empty when it names none. */
  readonly team: string;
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
        team: (settings.DEVELOPMENT_TEAM ?? "").trim(),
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

const decodeDevices = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      result: Schema.Struct({
        devices: Schema.Array(
          Schema.Struct({
            connectionProperties: Schema.optional(
              Schema.Struct({
                pairingState: Schema.optional(Schema.String),
                transportType: Schema.optional(Schema.String),
              }),
            ),
            deviceProperties: Schema.optional(
              Schema.Struct({
                name: Schema.optional(Schema.String),
                developerModeStatus: Schema.optional(Schema.String),
              }),
            ),
            hardwareProperties: Schema.optional(
              Schema.Struct({
                deviceType: Schema.optional(Schema.String),
                udid: Schema.optional(Schema.String),
              }),
            ),
          }),
        ),
      }),
    }),
  ),
);

export type Phone = AppTestPhone & { readonly id: string };

const NO_PHONE: Phone = { id: "", name: "", status: "not_connected" };

/**
 * The iPhone on a cable, the one furthest along when there are several. `devicectl` also lists
 * phones it only remembers, which have no transport, and ones on the same Wi-Fi.
 */
export function phoneIn(output: string): Phone {
  const phones = Option.match(decodeDevices(output), {
    onNone: () => [],
    onSome: ({ result }) =>
      result.devices.flatMap((device): Phone[] => {
        const { deviceType, udid } = device.hardwareProperties ?? {};
        const { pairingState, transportType } = device.connectionProperties ?? {};
        if (deviceType !== "iPhone" || transportType !== "wired" || udid === undefined) return [];
        const { name = "", developerModeStatus } = device.deviceProperties ?? {};
        return [
          {
            id: udid,
            name,
            status:
              pairingState !== "paired"
                ? "not_trusted"
                : developerModeStatus === "disabled"
                  ? "developer_mode_off"
                  : "ready",
          },
        ];
      }),
  });
  return (
    phones.find(({ status }) => status === "ready") ??
    phones.find(({ status }) => status === "developer_mode_off") ??
    phones[0] ??
    NO_PHONE
  );
}

/** Teams this Mac can sign for: a certificate's organizational unit is its team's id. */
export function teamsIn(certificates: string, identities: string): ReadonlyArray<string> {
  // Only identities that still work are listed there, by fingerprint.
  const usable = new Set(identities.match(/\b[0-9A-F]{40}\b/g));
  const teams = new Set<string>();
  for (const pem of certificates.match(
    /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
  ) ?? []) {
    try {
      const { fingerprint, subject } = new NodeCrypto.X509Certificate(pem);
      const team = /^OU=(\w+)$/m.exec(subject)?.[1];
      if (team !== undefined && usable.has(fingerprint.replaceAll(":", ""))) teams.add(team);
    } catch {
      // One unreadable certificate says nothing about the others.
    }
  }
  return [...teams];
}

/** What Apple's tools say for problems the user can fix. A taken id also reports a missing profile. */
const PHONE_FAILURES: ReadonlyArray<readonly [AppTestFailureStep, RegExp]> = [
  ["app_id_taken", /cannot be registered to your development team/i],
  ["app_limit", /maximum number of (?:installed )?apps/i],
  ["ios_missing", /iOS [\d.]+ is not installed/i],
  ["locked", /could not be, unlocked|device (?:is|was) (?:passcode )?(?:locked|protected)/i],
  ["developer_not_trusted", /not been explicitly trusted/i],
  [
    "no_team",
    /requires a development team|No Accounts?(?: for Team|: )|No signing certificate|Unable to log in with account/i,
  ],
];

export const phoneFailure = (output: string): AppTestFailureStep | null =>
  PHONE_FAILURES.find(([, pattern]) => pattern.test(output))?.[0] ?? null;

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
