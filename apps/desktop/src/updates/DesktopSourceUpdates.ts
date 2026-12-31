/**
 * DesktopSourceUpdates - updates for an app that scripts/stagerow-launcher.sh runs from a source
 * checkout. The app only looks for new commits; the launcher pulls and builds once the app quits.
 * Inert for downloaded and development builds, which DesktopUpdates covers.
 *
 * @module DesktopSourceUpdates
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopObservability from "../app/DesktopObservability.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as IpcChannels from "../ipc/channels.ts";

const STARTUP_DELAY = "15 seconds";
const POLL_INTERVAL = "5 minutes";
const GIT_TIMEOUT = "1 minute";

export class DesktopSourceUpdates extends Context.Service<
  DesktopSourceUpdates,
  {
    /** The newer commit the launcher can build, or null. */
    readonly available: Effect.Effect<string | null>;
    /** Quits for the launcher to update and reopen. False when the app stays open. */
    readonly updateAndRestart: Effect.Effect<boolean>;
  }
>()("@t3tools/desktop/updates/DesktopSourceUpdates") {}

const { logInfo, logWarning } = DesktopObservability.makeComponentLogger("desktop-source-updates");

/** @public */
export const make = Effect.gen(function* () {
  const config = yield* DesktopConfig.DesktopConfig;
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const electronApp = yield* ElectronApp.ElectronApp;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  const fileSystem = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const availableRef = yield* Ref.make<string | null>(null);

  const gitDirectory = environment.path.join(environment.rootDir, ".git");
  // Agents and terminals inherit the variable, so it must name this app's own checkout.
  const requestPath = Option.filter(
    config.sourceUpdateRequestPath,
    (path) =>
      !environment.isPackaged &&
      !environment.isDevelopment &&
      environment.path.dirname(path) === gitDirectory,
  );
  if (Option.isNone(requestPath)) {
    return DesktopSourceUpdates.of({
      available: Effect.succeed(null),
      updateAndRestart: Effect.succeed(false),
    });
  }

  /** None when git fails, as it does offline. */
  const git = Effect.fn("desktop.sourceUpdates.git")(
    function* (args: ReadonlyArray<string>) {
      const handle = yield* spawner.spawn(
        ChildProcess.make("git", args, {
          cwd: environment.rootDir,
          stdin: "ignore",
          stderr: "ignore",
          env: { GIT_TERMINAL_PROMPT: "0" },
          extendEnv: true,
          forceKillAfter: "1 second",
        }),
      );
      const [stdout, exitCode] = yield* Effect.all(
        [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
        { concurrency: "unbounded" },
      );
      return exitCode === 0 ? Option.some(stdout.trim()) : Option.none();
    },
    Effect.scoped,
    Effect.timeout(GIT_TIMEOUT),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

  const check = Effect.fn("desktop.sourceUpdates.check")(function* () {
    // FETCH_HEAD belongs to whoever else uses this checkout.
    if (Option.isNone(yield* git(["fetch", "--quiet", "--no-write-fetch-head"]))) return;
    const latest = yield* git(["rev-parse", "--verify", "@{upstream}"]);
    if (Option.isNone(latest)) return;
    // Compared with the build, not HEAD: someone may have pulled while the app was open.
    const built = yield* fileSystem
      .readFileString(environment.path.join(gitDirectory, "stagerow-built"))
      .pipe(Effect.orElseSucceed(() => ""));
    // The launcher only fast-forwards, so local commits would make the button do nothing.
    const canUpdate =
      built.trim() !== latest.value &&
      Option.isSome(yield* git(["merge-base", "--is-ancestor", "HEAD", latest.value]));
    const next = canUpdate ? latest.value : null;
    if ((yield* Ref.getAndSet(availableRef, next)) === next) return;
    yield* logInfo("source update availability changed", { commit: next });
    yield* electronWindow.sendAll(IpcChannels.SOURCE_UPDATE_AVAILABLE_CHANNEL, next);
  });

  yield* Effect.sleep(STARTUP_DELAY).pipe(
    Effect.andThen(check().pipe(Effect.andThen(Effect.sleep(POLL_INTERVAL)), Effect.forever)),
    Effect.forkScoped,
  );

  return DesktopSourceUpdates.of({
    available: Ref.get(availableRef),
    updateAndRestart: Effect.gen(function* () {
      if ((yield* Ref.get(availableRef)) === null) return false;
      yield* fileSystem.writeFileString(requestPath.value, "");
      yield* logInfo("quitting for the launcher to update");
      yield* electronApp.quit;
      return true;
    }).pipe(
      Effect.catch((error) =>
        logWarning("could not ask the launcher to update", { errorTag: error._tag }).pipe(
          Effect.as(false),
        ),
      ),
      Effect.withSpan("desktop.sourceUpdates.updateAndRestart"),
    ),
  });
});

export const layer = Layer.effect(DesktopSourceUpdates, make);
