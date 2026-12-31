import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { AppTestState } from "@t3tools/contracts/appTest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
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

/** A Mac with Xcode ready and an iPhone app, until a test says otherwise. */
const mac = (
  options: {
    readonly platform?: NodeJS.Platform;
    readonly files?: Readonly<Record<string, string>>;
    readonly replies?: Readonly<Record<string, Reply>>;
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
        readFileString: (path) => Effect.succeed(files[path] ?? ""),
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

const runToEnd = Effect.gen(function* () {
  const tests = yield* AppTestService.AppTestService;
  yield* tests.start(ROOT);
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
    expect((yield* runToEnd).run).toMatchObject({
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
    expect((yield* runToEnd).run).toMatchObject({ phase: "open", platform: "macos" });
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
    expect((yield* runToEnd).run).toMatchObject({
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
