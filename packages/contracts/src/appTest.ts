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

export const AppTestDevice = Schema.Literals(["simulator", "phone"]);
export type AppTestDevice = typeof AppTestDevice.Type;

/** The iPhone on a cable to the environment's Mac. */
export const AppTestPhone = Schema.Struct({
  /** Empty when there is none, and possibly before the phone trusts the Mac. */
  name: Schema.String,
  status: Schema.Literals(["not_connected", "not_trusted", "developer_mode_off", "ready"]),
});
export type AppTestPhone = typeof AppTestPhone.Type;

export const AppTestFailureStep = Schema.Literals([
  "project",
  "build",
  "simulator",
  "open",
  // Only on an iPhone, each with something the user can do about it.
  "no_team",
  "app_id_taken",
  "ios_missing",
  "app_limit",
  "locked",
  "developer_not_trusted",
]);
export type AppTestFailureStep = typeof AppTestFailureStep.Type;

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
  /** Set when the app goes to an iPhone instead. */
  phone: Schema.optional(Schema.Struct({ name: Schema.String })),
  failure: Schema.NullOr(
    Schema.Struct({
      step: AppTestFailureStep,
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
  /** Left out when an iPhone is no choice: another kind of app, or tools that are not ready. */
  phone: Schema.optional(AppTestPhone),
  run: Schema.NullOr(AppTestRun),
});
export type AppTestState = typeof AppTestState.Type;

export const AppTestInput = Schema.Struct({ projectId: ProjectId });
export type AppTestInput = typeof AppTestInput.Type;

export const AppTestStartInput = Schema.Struct({
  projectId: ProjectId,
  /** Where an iPhone app opens. Left out, a simulator. */
  device: Schema.optional(AppTestDevice),
});
export type AppTestStartInput = typeof AppTestStartInput.Type;

export class AppTestError extends Schema.TaggedError<AppTestError>()("AppTestError", {
  projectId: ProjectId,
}) {
  override get message(): string {
    return "This project's folder could not be found on the environment.";
  }
}
