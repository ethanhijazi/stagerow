import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createAppTestEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    state: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:app-test:state",
      tag: WS_METHODS.subscribeAppTest,
      // Coming back to the view looks at the folder and the tools again.
      idleTtlMs: 0,
    }),
    check: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:app-test:check",
      tag: WS_METHODS.appTestCheck,
    }),
    start: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:app-test:start",
      tag: WS_METHODS.appTestStart,
    }),
    cancel: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:app-test:cancel",
      tag: WS_METHODS.appTestCancel,
    }),
  };
}
