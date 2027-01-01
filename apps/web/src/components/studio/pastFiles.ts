import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/rpc";

import { connectionAtomRuntime } from "../../connection/runtime";

/** A copy of a past version's files, which the server makes on demand. */
export const pastFiles = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "stagerow:past-files",
  tag: WS_METHODS.stagerowOpenSnapshot,
  // The server may have removed the copy since, so coming back asks again.
  idleTtlMs: 0,
});
