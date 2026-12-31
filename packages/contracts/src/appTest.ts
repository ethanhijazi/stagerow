import * as Schema from "effect/Schema";

import { IsoDateTime, ProjectId } from "./baseSchemas.ts";

/** Building and opening the Apple app a project contains, on the environment's own Mac. */
export const AppTestPlatform = Schema.Literals(["ios", "macos"]);
export type AppTestPlatform = typeof AppTestPlatform.Type;

export const AppTestProject = Schema.Struct({
  kind: Schema.Literals(["workspace", "project", "package"]),
  /** Relative to the project folder. */
  path: Schema.String,
  /** Read from the project's text, so empty when it does not say; Xcode decides at build time. */
  platforms: Schema.Array(AppTestPlatform),
});
export type AppTestProject = typeof AppTestProject.Type;

export const AppTestReadiness = Schema.Literals([
  "not_mac",
  "no_xcode",
  /** Xcode is installed, but the Mac's command line points at something else. */
  "not_selected",
  /** First launch or the licence is still open. */
  "not_set_up",
  "no_simulator",
  "ready",
]);
export type AppTestReadiness = typeof AppTestReadiness.Type;

export const AppTestRun = Schema.Struct({
  /** `open`: the app was started. `failed` and `cancelled` end a run too. */
  phase: Schema.Literals([
    "preparing",
    "building",
    "starting_simulator",
    "opening",
    "open",
    "failed",
    "cancelled",
  ]),
  startedAt: IsoDateTime,
  endedAt: Schema.NullOr(IsoDateTime),
  appName: Schema.NullOr(Schema.String),
  platform: Schema.NullOr(AppTestPlatform),
  simulator: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  failure: Schema.NullOr(
    Schema.Struct({
      step: Schema.Literals(["project", "build", "simulator", "open"]),
      /** The useful part of what the tools printed, untranslated. */
      output: Schema.String,
    }),
  ),
});
export type AppTestRun = typeof AppTestRun.Type;

export const AppTestState = Schema.Struct({
  /** Null when the folder holds no Apple app. */
  project: Schema.NullOr(AppTestProject),
  readiness: AppTestReadiness,
  /** Where an Xcode that is not selected was found. */
  xcodePath: Schema.NullOr(Schema.String),
  run: Schema.NullOr(AppTestRun),
});
export type AppTestState = typeof AppTestState.Type;

export const AppTestInput = Schema.Struct({ projectId: ProjectId });
export type AppTestInput = typeof AppTestInput.Type;

export class AppTestError extends Schema.TaggedError<AppTestError>()("AppTestError", {
  projectId: ProjectId,
}) {
  override get message(): string {
    return "This project's folder could not be found on the environment.";
  }
}
