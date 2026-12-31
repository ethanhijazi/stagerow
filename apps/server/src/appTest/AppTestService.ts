import type {
  AppTestPlatform,
  AppTestProject,
  AppTestReadiness,
  AppTestRun,
  AppTestState,
} from "@t3tools/contracts/appTest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ProcessRunner from "../processRunner.ts";
import { shouldExcludeTerminalEnvKey } from "../terminal/Manager.ts";
import {
  type AppTarget,
  appTargetIn,
  buildLog,
  isAppPackage,
  pickSimulator,
  platformsIn,
  schemesIn,
  type Simulator,
  simulatorsIn,
} from "./xcode.ts";

export class AppTestService extends Context.Service<
  AppTestService,
  {
    /** Looks at the folder and the Mac's tools, then follows both and any run. */
    readonly watch: (root: string) => Stream.Stream<AppTestState>;
    readonly check: (root: string) => Effect.Effect<void>;
    /** Builds and opens the app. Runs the project's own code, so only for someone who may do that. */
    readonly start: (root: string) => Effect.Effect<void>;
    readonly cancel: (root: string) => Effect.Effect<void>;
  }
>()("t3/appTest/AppTestService") {}

class AppTestFailure extends Schema.TaggedError<AppTestFailure>()("AppTestFailure", {
  step: Schema.Literals(["project", "build", "simulator", "open"]),
  output: Schema.String,
}) {}

/** The Mac cannot build yet. The notice for `readiness` says why, so the run just goes away. */
class NotReady extends Schema.TaggedError<NotReady>()("NotReady", {}) {}

const XCODE_APPS = ["/Applications/Xcode.app", "/Applications/Xcode-beta.app"];
const SKIPPED_FOLDERS = new Set(["node_modules", "Pods", "Carthage", "DerivedData", "build"]);
const SEARCH_DEPTH = 2;
const SEARCH_LIMIT = 200;
const MAX_SCHEMES = 8;

const now = Effect.map(DateTime.now, DateTime.formatIso);

const findProject = Effect.fn("AppTestService.findProject")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const read = (file: string) => fs.readFileString(file).pipe(Effect.orElseSucceed(() => ""));
  let folders = [root];
  for (let depth = 0; depth <= SEARCH_DEPTH; depth += 1) {
    const next: string[] = [];
    for (const folder of folders) {
      const names = (yield* fs
        .readDirectory(folder)
        .pipe(Effect.orElseSucceed((): string[] => []))).toSorted();
      const found = (kind: AppTestProject["kind"], name: string, text: string) => ({
        kind,
        path: path.relative(root, path.join(folder, name)),
        platforms: platformsIn(kind, text),
      });
      const projects = names.filter((name) => name.endsWith(".xcodeproj"));
      const workspace = names.find((name) => name.endsWith(".xcworkspace"));
      if (workspace !== undefined || projects[0] !== undefined) {
        const used = workspace === undefined ? projects.slice(0, 1) : projects;
        const texts = yield* Effect.forEach(used, (name) =>
          read(path.join(folder, name, "project.pbxproj")),
        );
        return workspace === undefined
          ? found("project", projects[0]!, texts.join("\n"))
          : found("workspace", workspace, texts.join("\n"));
      }
      if (names.includes("Package.swift")) {
        const manifest = yield* read(path.join(folder, "Package.swift"));
        if (isAppPackage(manifest)) return found("package", "Package.swift", manifest);
      }
      for (const name of names)
        if (!name.startsWith(".") && !SKIPPED_FOLDERS.has(name)) next.push(path.join(folder, name));
    }
    // A file here reads as an empty folder.
    folders = next.slice(0, SEARCH_LIMIT);
  }
  return null;
});

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const platform = yield* HostProcess.Platform;
  const hostEnvironment = yield* HostProcess.Environment;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const runs = yield* FiberMap.make<string>();
  const states = new Map<string, SubscriptionRef.SubscriptionRef<AppTestState>>();

  // The runner adds to the server's environment, so what must not pass is blanked out.
  const env = Object.fromEntries(
    Object.entries(hostEnvironment).map(([key, value]) => [
      key,
      shouldExcludeTerminalEnvKey(key) ? undefined : value,
    ]),
  );

  const run = (
    command: string,
    args: ReadonlyArray<string>,
    options: {
      readonly cwd?: string;
      readonly timeout?: Duration.Input;
      readonly onStdoutChunk?: (chunk: Uint8Array) => void;
    } = {},
  ) =>
    runner.run({ command, args, env, outputMode: "truncate", ...options }).pipe(
      Effect.map(({ code, stdout, stderr }) => ({ ok: code === 0, stdout, stderr })),
      Effect.catch((error) => Effect.succeed({ ok: false, stdout: "", stderr: error.message })),
    );

  const stateOf = Effect.fn("AppTestService.stateOf")(function* (root: string) {
    const known = states.get(root);
    if (known !== undefined) return known;
    const created = yield* SubscriptionRef.make<AppTestState>({
      project: null,
      readiness: "not_mac",
      xcodePath: null,
      run: null,
    });
    // Another caller can have made it meanwhile.
    const ref = states.get(root) ?? created;
    states.set(root, ref);
    return ref;
  });

  const inspectTools = Effect.fn("AppTestService.inspectTools")(function* (
    platforms: ReadonlyArray<AppTestPlatform>,
  ) {
    const result = (
      readiness: AppTestReadiness,
      more: { xcodePath?: string; simulators?: ReadonlyArray<Simulator> } = {},
    ) => ({ readiness, xcodePath: null, simulators: [], ...more });
    if (platform !== "darwin") return result("not_mac");
    // Asked first: without any tools, macOS answers the others with an install dialog.
    const selected = yield* run("xcode-select", ["-p"]);
    // The Command Line Tools have no xcodebuild of their own.
    const usable =
      selected.ok &&
      (yield* fs
        .exists(path.join(selected.stdout.trim(), "usr/bin/xcodebuild"))
        .pipe(Effect.orElseSucceed(() => false)));
    if (!usable) {
      for (const xcodePath of XCODE_APPS)
        if (yield* fs.exists(xcodePath).pipe(Effect.orElseSucceed(() => false)))
          return result("not_selected", { xcodePath });
      return result("no_xcode");
    }
    if (!(yield* run("xcodebuild", ["-checkFirstLaunchStatus"])).ok) return result("not_set_up");
    // Also fails while the licence is not accepted.
    const listed = yield* run("xcrun", ["simctl", "list", "devices", "available", "--json"]);
    if (!listed.ok) return result("not_set_up");
    const simulators = simulatorsIn(listed.stdout);
    const needsSimulator = platforms.includes("ios") && !platforms.includes("macos");
    return result(needsSimulator && simulators.length === 0 ? "no_simulator" : "ready", {
      simulators,
    });
  });

  const inspect = Effect.fn("AppTestService.inspect")(function* (root: string) {
    const ref = yield* stateOf(root);
    const project = yield* findProject(root).pipe(Effect.provideContext(context));
    const tools =
      project === null
        ? { readiness: "ready" as const, xcodePath: null, simulators: [] }
        : yield* inspectTools(project.platforms);
    yield* SubscriptionRef.update(ref, (state) => ({
      ...state,
      project,
      readiness: tools.readiness,
      xcodePath: tools.xcodePath,
    }));
    return { project, ...tools };
  });

  const test = Effect.fn("AppTestService.test")(function* (root: string) {
    const ref = yield* stateOf(root);
    const patch = (change: Partial<AppTestRun>) =>
      SubscriptionRef.update(ref, (state) =>
        state.run === null ? state : { ...state, run: { ...state.run, ...change } },
      );
    const fail = (step: AppTestFailure["step"], output: string) =>
      new AppTestFailure({ step, output: output.replaceAll(`${root}/`, "").trim().slice(-6_000) });
    const startedAt = yield* now;
    yield* SubscriptionRef.update(ref, (state) => ({
      ...state,
      run: {
        phase: "preparing" as const,
        startedAt,
        endedAt: null,
        appName: null,
        platform: null,
        simulator: null,
        failure: null,
      },
    }));

    const steps = Effect.gen(function* () {
      const { project, readiness, simulators } = yield* inspect(root);
      if (project === null || readiness !== "ready") return yield* new NotReady();

      const file = path.join(root, project.path);
      const cwd = path.dirname(file);
      const container = project.kind === "package" ? [] : [`-${project.kind}`, file];
      const xcodebuild = (args: ReadonlyArray<string>) =>
        run("xcodebuild", [...container, ...args], { cwd, timeout: "10 minutes" });

      const listed = yield* xcodebuild(["-list", "-json"]);
      if (!listed.ok) return yield* fail("project", listed.stderr);
      const name = project.kind === "package" ? path.basename(cwd) : path.parse(project.path).name;
      let found: { readonly scheme: string; readonly app: AppTarget } | null = null;
      let lastError = "";
      for (const scheme of schemesIn(listed.stdout, name).slice(0, MAX_SCHEMES)) {
        const settings = yield* xcodebuild([
          "-scheme",
          scheme,
          "-configuration",
          "Debug",
          "-showBuildSettings",
          "-json",
        ]);
        const app = settings.ok ? appTargetIn(settings.stdout, project.kind) : null;
        if (app !== null) {
          found = { scheme, app };
          break;
        }
        if (!settings.ok) lastError = settings.stderr;
      }
      if (found === null)
        return yield* fail("project", lastError || "No scheme in this project builds an app.");
      const { app, scheme } = found;

      const simulator = app.platforms.includes("ios")
        ? pickSimulator(simulators, app.ipadOnly)
        : null;
      if (simulator === null && !app.platforms.includes("macos")) {
        yield* SubscriptionRef.update(ref, (state) => ({
          ...state,
          readiness: "no_simulator" as const,
        }));
        return yield* new NotReady();
      }
      yield* patch({
        phase: "building",
        appName: app.name,
        platform: simulator === null ? "macos" : "ios",
        simulator: simulator === null ? null : { id: simulator.id, name: simulator.name },
      });
      const target = [
        "-scheme",
        scheme,
        "-configuration",
        "Debug",
        "-destination",
        simulator === null ? "platform=macOS" : `platform=iOS Simulator,id=${simulator.id}`,
      ];
      const log = buildLog(root);
      const built = yield* run(
        "xcodebuild",
        [
          ...container,
          ...target,
          "-quiet",
          // "Sign to Run Locally", so a Mac app needs no developer account.
          ...(simulator === null ? ["CODE_SIGN_IDENTITY=-"] : []),
          "build",
        ],
        { cwd, timeout: "60 minutes", onStdoutChunk: log.write },
      );
      if (!built.ok) return yield* fail("build", log.excerpt(built.stderr));

      const settings = yield* xcodebuild([
        ...target,
        "-sdk",
        simulator === null ? "macosx" : "iphonesimulator",
        "-showBuildSettings",
        "-json",
      ]);
      const product = appTargetIn(settings.stdout, project.kind);
      if (product === null)
        return yield* fail("open", settings.stderr || "Xcode did not say where the built app is.");

      if (simulator === null) {
        yield* patch({ phase: "opening" });
        const opened = yield* run("open", ["-n", product.productPath]);
        if (!opened.ok) return yield* fail("open", opened.stderr);
        return;
      }
      yield* patch({ phase: "starting_simulator" });
      const booted = yield* run("xcrun", ["simctl", "bootstatus", simulator.id, "-b"], {
        timeout: "5 minutes",
      });
      if (!booted.ok) return yield* fail("simulator", booted.stderr || booted.stdout);
      yield* patch({ phase: "opening" });
      const installed = yield* run(
        "xcrun",
        ["simctl", "install", simulator.id, product.productPath],
        { timeout: "5 minutes" },
      );
      if (!installed.ok) return yield* fail("open", installed.stderr);
      const launched = yield* run("xcrun", [
        "simctl",
        "launch",
        "--terminate-running-process",
        simulator.id,
        product.bundleId,
      ]);
      if (!launched.ok) return yield* fail("open", launched.stderr);
    });

    const end = (change: Partial<AppTestRun>) =>
      now.pipe(Effect.flatMap((endedAt) => patch({ endedAt, ...change })));
    yield* steps.pipe(
      Effect.andThen(end({ phase: "open" })),
      Effect.catchTags({
        AppTestFailure: ({ step, output }) => end({ phase: "failed", failure: { step, output } }),
        NotReady: () => SubscriptionRef.update(ref, (state) => ({ ...state, run: null })),
      }),
      Effect.onInterrupt(() => end({ phase: "cancelled" })),
    );
  });

  return AppTestService.of({
    watch: (root) =>
      Stream.unwrap(
        inspect(root).pipe(
          Effect.andThen(stateOf(root)),
          Effect.map((ref) => SubscriptionRef.changes(ref)),
        ),
      ),
    check: Effect.fn("AppTestService.check")(function* (root) {
      yield* inspect(root);
    }),
    start: Effect.fn("AppTestService.start")(function* (root) {
      yield* FiberMap.run(runs, root, test(root), { onlyIfMissing: true });
    }),
    cancel: Effect.fn("AppTestService.cancel")(function* (root) {
      yield* FiberMap.remove(runs, root);
    }),
  });
});

export const layer = Layer.effect(AppTestService, make);
