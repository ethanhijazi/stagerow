import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { AppTestDevice, AppTestState } from "@t3tools/contracts/appTest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as ProcessRunner from "../processRunner.ts";
import * as AppTestService from "./AppTestService.ts";

const ROOT = "/work/game";
const DEVELOPER = "/Applications/Xcode.app/Contents/Developer";
const PBXPROJ = `${ROOT}/ios/Game.xcodeproj/project.pbxproj`;

type Reply = { readonly code?: number; readonly stdout?: string; readonly stderr?: string };

const settings = (platforms: string, buildDir: string) =>
  JSON.stringify([
    {
      target: "Game",
      buildSettings: {
        PRODUCT_TYPE: "com.apple.product-type.application",
        SUPPORTED_PLATFORMS: platforms,
        PRODUCT_NAME: "Game",
        FULL_PRODUCT_NAME: "Game.app",
        PRODUCT_BUNDLE_IDENTIFIER: "com.example.game",
        TARGET_BUILD_DIR: buildDir,
        TARGETED_DEVICE_FAMILY: "1,2",
      },
    },
  ]);

const SIMULATORS = JSON.stringify({
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-17-5": [
      { udid: "OLD", name: "iPhone 15", state: "Shutdown" },
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
      { udid: "PAD", name: "iPad Air", state: "Shutdown" },
      { udid: "NEW", name: "iPhone 17", state: "Shutdown" },
    ],
    "com.apple.CoreSimulator.SimRuntime.watchOS-26-0": [
      { udid: "WATCH", name: "Apple Watch", state: "Booted" },
    ],
  },
});

/** A made-up "Apple Development" certificate for team TEAM123456, and its fingerprint. */
const CERTIFICATE = `-----BEGIN CERTIFICATE-----
MIICTjCCAfOgAwIBAgIUNMmt+zJgRFy0AV68oXZBvKq/i2swCgYIKoZIzj0EAwIw
fDESMBAGCgmSJomT8ixkAQEMAlgxMTcwNQYDVQQDDC5BcHBsZSBEZXZlbG9wbWVu
dDogbWVAZXhhbXBsZS5jb20gKENFUlQxMjM0NTYpMRMwEQYDVQQLDApURUFNMTIz
NDU2MQswCQYDVQQKDAJNZTELMAkGA1UEBhMCVVMwHhcNMjYxMjMxMjM0NDU2WhcN
MzYxMjI4MjM0NDU2WjB8MRIwEAYKCZImiZPyLGQBAQwCWDExNzA1BgNVBAMMLkFw
cGxlIERldmVsb3BtZW50OiBtZUBleGFtcGxlLmNvbSAoQ0VSVDEyMzQ1NikxEzAR
BgNVBAsMClRFQU0xMjM0NTYxCzAJBgNVBAoMAk1lMQswCQYDVQQGEwJVUzBZMBMG
ByqGSM49AgEGCCqGSM49AwEHA0IABK7ORWfqylEqZcdvk67m/WjXUBuQUzS738ly
cGuI6XLp1YMAVrfBRQwIdoEeVUH8Zb3rz2/kOfNGnM4C6cDV71+jUzBRMB0GA1Ud
DgQWBBQ5ltyjtjgqcBKqHoHoI5OmnohcbzAfBgNVHSMEGDAWgBQ5ltyjtjgqcBKq
HoHoI5OmnohcbzAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0kAMEYCIQCJ
DT5JJZdemtUXP5hygdvbUhI8CW+47n0KkWu2KbVWxgIhAN6O3cZVyq5xblJY29n6
fHiNAmQhyfcvmsnSUeJQw+aL
-----END CERTIFICATE-----
`;
const IDENTITY = `  1) 7A3A6A29525E1733B20C82E68F0AD790867E8EE8 "Apple Development: me@example.com (CERT123456)"`;

const devices = (
  phone: { transport?: string; pairing?: string; developerMode?: string; type?: string } = {},
) =>
  JSON.stringify({
    info: { outcome: "success", jsonVersion: 2 },
    result: {
      devices: [
        // One it remembers, which is not here now.
        {
          connectionProperties: { pairingState: "paired", tunnelState: "unavailable" },
          deviceProperties: { developerModeStatus: "enabled", name: "Old iPhone" },
          hardwareProperties: { deviceType: "iPhone", platform: "iOS", udid: "GONE" },
        },
        {
          connectionProperties: {
            pairingState: phone.pairing ?? "paired",
            transportType: phone.transport ?? "wired",
            tunnelState: "disconnected",
          },
          deviceProperties: {
            developerModeStatus: phone.developerMode ?? "enabled",
            name: "My phone",
          },
          hardwareProperties: {
            deviceType: phone.type ?? "iPhone",
            platform: "iOS",
            udid: "PHONE",
          },
        },
      ],
    },
  });

/** A Mac with Xcode ready and an iPhone app, until a test says otherwise. */
const mac = (
  options: {
    readonly platform?: NodeJS.Platform;
    readonly files?: Readonly<Record<string, string>>;
    readonly replies?: Readonly<Record<string, Reply>>;
    /** What `devicectl` writes about connected devices. */
    readonly devices?: string;
    /** A command that never ends, and what to do once it has started. */
    readonly hang?: { readonly command: string; readonly started: Deferred.Deferred<void> };
  } = {},
) => {
  const commands: string[] = [];
  const files: Readonly<Record<string, string>> = options.files ?? {
    [`${DEVELOPER}/usr/bin/xcodebuild`]: "",
    [PBXPROJ]: "SDKROOT = iphoneos;",
  };
  const paths = Object.keys(files);
  const replies: Readonly<Record<string, Reply>> = {
    ...options.replies,
    "xcode-select -p": options.replies?.["xcode-select -p"] ?? { stdout: `${DEVELOPER}\n` },
    "simctl list": options.replies?.["simctl list"] ?? { stdout: SIMULATORS },
    " -list ": { stdout: '{"project":{"schemes":["GameTests","Kit","Game"]}}' },
    "-destination": options.replies?.["-destination"] ?? {
      stdout: `note: resolving\n${settings("iphoneos iphonesimulator", "/derived/Debug-iphonesimulator")}`,
    },
    "-showBuildSettings": options.replies?.["-showBuildSettings"] ?? {
      stdout: settings("iphoneos iphonesimulator", "/derived/Debug-iphoneos"),
    },
  };
  const layer = AppTestService.layer.pipe(
    Layer.provide(
      Layer.succeed(
        ProcessRunner.ProcessRunner,
        ProcessRunner.ProcessRunner.of({
          run: ({ command, args, onStdoutChunk }) =>
            Effect.gen(function* () {
              const line = [command, ...args].join(" ");
              commands.push(line);
              if (options.hang !== undefined && line.includes(options.hang.command)) {
                yield* Deferred.succeed(options.hang.started, undefined);
                return yield* Effect.never;
              }
              const reply = Object.entries(replies).find(([part]) => line.includes(part))?.[1];
              const stdout = reply?.stdout ?? "";
              onStdoutChunk?.(new TextEncoder().encode(stdout));
              return {
                stdout,
                stderr: reply?.stderr ?? "",
                code: (reply?.code ?? 0) as ProcessRunner.ProcessRunOutput["code"],
                timedOut: false,
                stdoutTruncated: false,
                stderrTruncated: false,
                stdoutInvalidUtf8: false,
                stderrInvalidUtf8: false,
              };
            }),
        }),
      ),
    ),
    Layer.provide(
      FileSystem.layerNoop({
        exists: (path) =>
          Effect.succeed(paths.some((file) => file === path || file.startsWith(`${path}/`))),
        makeTempDirectoryScoped: () => Effect.succeed("/tmp/iphone"),
        readFileString: (path) =>
          Effect.succeed(
            path === "/tmp/iphone/devices.json" ? (options.devices ?? "") : (files[path] ?? ""),
          ),
        readDirectory: (path) =>
          Effect.succeed([
            ...new Set(
              paths
                .filter((file) => file.startsWith(`${path}/`))
                .map((file) => file.slice(path.length + 1).split("/")[0]!),
            ),
          ]),
      }),
    ),
    Layer.provide(NodeServices.layer),
    Layer.provide(Layer.succeed(HostProcess.Platform, options.platform ?? "darwin")),
  );
  return { commands, layer };
};

const firstState = Effect.gen(function* () {
  const tests = yield* AppTestService.AppTestService;
  return Option.getOrThrow(yield* Stream.runHead(tests.watch(ROOT)));
});

const stateWhen = (done: (state: AppTestState) => boolean) =>
  Effect.gen(function* () {
    const tests = yield* AppTestService.AppTestService;
    return Option.getOrThrow(
      yield* tests.watch(ROOT).pipe(Stream.filter(done), Stream.take(1), Stream.runHead),
    );
  });

const runToEnd = (device?: AppTestDevice) =>
  Effect.gen(function* () {
    const tests = yield* AppTestService.AppTestService;
    yield* tests.start(ROOT, device);
    return yield* stateWhen(({ run }) => run !== null && run.endedAt !== null);
  });

const CLT = { "xcode-select -p": { stdout: "/Library/Developer/CommandLineTools\n" } };

it.effect.each([
  ["not_mac", { platform: "linux" }],
  ["no_xcode", { files: { [PBXPROJ]: "SDKROOT = iphoneos;" }, replies: CLT }],
  ["no_xcode", { files: { [PBXPROJ]: "" }, replies: { "xcode-select -p": { code: 2 } } }],
  ["not_selected", { replies: CLT }],
  ["not_set_up", { replies: { "-checkFirstLaunchStatus": { code: 69 } } }],
  ["not_set_up", { replies: { "simctl list": { code: 69, stderr: "agree to the license" } } }],
  ["no_simulator", { replies: { "simctl list": { stdout: '{"devices":{}}' } } }],
  ["ready", {}],
] as const)("reports %s, and never runs the project to find out", ([readiness, options]) => {
  const { commands, layer } = mac(options);
  return Effect.gen(function* () {
    const state = yield* firstState;
    expect(state).toMatchObject({ readiness, project: { path: "ios/Game.xcodeproj" }, run: null });
    expect(commands.filter((command) => command.includes("Game"))).toEqual([]);
    // Without an Xcode, macOS answers these with an install dialog.
    if (readiness === "no_xcode" || readiness === "not_selected")
      expect(commands).toEqual(["xcode-select -p"]);
  }).pipe(Effect.provide(layer));
});

it.effect("builds an iPhone app, then opens it on the newest iPhone simulator", () => {
  const { commands, layer } = mac();
  return Effect.gen(function* () {
    expect((yield* runToEnd()).run).toMatchObject({
      phase: "open",
      appName: "Game",
      platform: "ios",
      simulator: { id: "NEW", name: "iPhone 17" },
      failure: null,
    });
    const project = `-project ${ROOT}/ios/Game.xcodeproj`;
    const scheme = "-scheme Game -configuration Debug";
    const destination = "-destination platform=iOS Simulator,id=NEW";
    const start = commands.findIndex((command) => command.includes("-list"));
    expect(commands.slice(start, start + 7)).toEqual([
      `xcodebuild ${project} -list -json`,
      `xcodebuild ${project} ${scheme} -showBuildSettings -json`,
      `xcodebuild ${project} ${scheme} ${destination} -quiet build`,
      `xcodebuild ${project} ${scheme} ${destination} -sdk iphonesimulator -showBuildSettings -json`,
      "xcrun simctl bootstatus NEW -b",
      "xcrun simctl install NEW /derived/Debug-iphonesimulator/Game.app",
      "xcrun simctl launch --terminate-running-process NEW com.example.game",
    ]);
  }).pipe(Effect.provide(layer));
});

it.effect("opens a Mac app on the Mac, with no simulator installed", () => {
  const mac_ = settings("macosx", "/derived/Debug");
  const { commands, layer } = mac({
    files: {
      [`${DEVELOPER}/usr/bin/xcodebuild`]: "",
      [PBXPROJ]: "SDKROOT = macosx;",
    },
    replies: {
      "simctl list": { stdout: '{"devices":{}}' },
      "-destination": { stdout: mac_ },
      "-showBuildSettings": { stdout: mac_ },
    },
  });
  return Effect.gen(function* () {
    expect((yield* runToEnd()).run).toMatchObject({ phase: "open", platform: "macos" });
    expect(commands).toContain("open -n /derived/Debug/Game.app");
    expect(commands.some((command) => command.includes("simctl boot"))).toBe(false);
  }).pipe(Effect.provide(layer));
});

it.effect("keeps a failed build's errors and drops the rest", () => {
  const { commands, layer } = mac({
    replies: {
      "-quiet build": {
        code: 65,
        stdout: [
          `${ROOT}/ios/Kit.swift:1:1: warning: unused`,
          `${ROOT}/ios/Game.swift:4:9: error: cannot find 'player' in scope`,
          `${ROOT}/ios/Game.swift:4:9: error: cannot find 'player' in scope`,
        ].join("\n"),
        stderr: "** BUILD FAILED **",
      },
    },
  });
  return Effect.gen(function* () {
    expect((yield* runToEnd()).run).toMatchObject({
      phase: "failed",
      failure: {
        step: "build",
        output: "ios/Game.swift:4:9: error: cannot find 'player' in scope",
      },
    });
    expect(commands.some((command) => command.includes("simctl install"))).toBe(false);
  }).pipe(Effect.provide(layer));
});

it.effect("cancels a build, and starts one build however often Test is pressed", () =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>();
    const { commands, layer } = mac({ hang: { command: "-quiet build", started } });
    yield* Effect.gen(function* () {
      const tests = yield* AppTestService.AppTestService;
      yield* tests.start(ROOT);
      yield* Deferred.await(started);
      yield* tests.start(ROOT);
      yield* tests.cancel(ROOT);
      expect((yield* firstState).run).toMatchObject({ phase: "cancelled" });
      expect(commands.filter((command) => command.includes("-quiet build"))).toHaveLength(1);
      expect(commands.some((command) => command.includes("simctl install"))).toBe(false);
    }).pipe(Effect.provide(layer));
  }),
);

const SIGNED_IN = {
  "find-certificate": { stdout: CERTIFICATE },
  "find-identity": { stdout: IDENTITY },
  "defaults read": { code: 1 },
};

it.effect.each([
  ["not_connected", ""],
  ["not_connected", devices({ transport: "localNetwork" })],
  ["not_connected", devices({ type: "iPad" })],
  ["not_trusted", devices({ pairing: "unpaired" })],
  ["developer_mode_off", devices({ developerMode: "disabled" })],
  ["ready", devices()],
] as const)("sees an iPhone that is %s, and builds only when it is ready", ([status, listed]) => {
  const { commands, layer } = mac({ devices: listed, replies: SIGNED_IN });
  return Effect.gen(function* () {
    expect((yield* firstState).phone?.status).toBe(status);
    if (status === "ready") return;
    const tests = yield* AppTestService.AppTestService;
    const gaveUp = yield* tests.watch(ROOT).pipe(
      Stream.dropWhile(({ run }) => run === null),
      Stream.filter(({ run }) => run === null),
      Stream.runHead,
      Effect.forkChild({ startImmediately: true }),
    );
    yield* tests.start(ROOT, "phone");
    yield* Fiber.join(gaveUp);
    expect(commands.some((command) => command.includes("-scheme"))).toBe(false);
  }).pipe(Effect.provide(layer));
});

it.effect("signs for the iPhone without touching the project, then installs and opens it", () => {
  // No simulator is installed, and none is needed.
  const { commands, layer } = mac({
    devices: devices(),
    replies: { ...SIGNED_IN, "simctl list": { stdout: '{"devices":{}}' } },
  });
  return Effect.gen(function* () {
    expect((yield* runToEnd("phone")).run).toMatchObject({
      phase: "open",
      appName: "Game",
      simulator: null,
      phone: { name: "My phone" },
      failure: null,
    });
    const project = `-project ${ROOT}/ios/Game.xcodeproj -scheme Game -configuration Debug`;
    const target = `${project} -destination platform=iOS,id=PHONE DEVELOPMENT_TEAM=TEAM123456 CODE_SIGN_STYLE=Automatic`;
    const start = commands.findIndex((command) => command.includes("-quiet"));
    expect(commands.slice(start, start + 4)).toEqual([
      `xcodebuild ${target} -quiet -allowProvisioningUpdates -allowProvisioningDeviceRegistration build`,
      `xcodebuild ${target} -sdk iphoneos -showBuildSettings -json`,
      "xcrun devicectl device install app --device PHONE /derived/Debug-iphonesimulator/Game.app",
      "xcrun devicectl device process launch --device PHONE --terminate-existing com.example.game",
    ]);
  }).pipe(Effect.provide(layer));
});

it.effect.each([
  // A certificate whose key is gone or revoked cannot sign, and there is nothing else to go by.
  ["no_team", { "find-identity": { stdout: "     0 valid identities found" } }],
  [
    "no_team",
    { "-quiet": { code: 65, stdout: 'Game.xcodeproj: error: No Account for Team "TEAM123456".' } },
  ],
  [
    "app_id_taken",
    {
      "-quiet": {
        code: 65,
        stdout: [
          'Game.xcodeproj: error: Failed Registering Bundle Identifier: The app identifier "com.example.game" cannot be registered to your development team because it is not available.',
          "Game.xcodeproj: error: No profiles for 'com.example.game' were found",
        ].join("\n"),
      },
    },
  ],
  [
    "app_limit",
    {
      "device install": {
        code: 1,
        stderr:
          "This device has reached the maximum number of installed apps using a free developer profile",
      },
    },
  ],
  [
    "locked",
    {
      "process launch": {
        code: 1,
        stderr:
          "Unable to launch com.example.game because the device was not, or could not be, unlocked.",
      },
    },
  ],
  [
    "developer_not_trusted",
    {
      "process launch": {
        code: 1,
        stderr:
          "Unable to launch com.example.game because it has an invalid code signature, inadequate entitlements or its profile has not been explicitly trusted by the user.",
      },
    },
  ],
] as const)("tells the user about %s", ([step, replies]) => {
  const { layer } = mac({ devices: devices(), replies: { ...SIGNED_IN, ...replies } });
  return Effect.gen(function* () {
    expect((yield* runToEnd("phone")).run).toMatchObject({ phase: "failed", failure: { step } });
  }).pipe(Effect.provide(layer));
});
