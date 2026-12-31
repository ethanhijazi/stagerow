import { createAppTestEnvironmentAtoms } from "@t3tools/client-runtime/state/app-test";

import { connectionAtomRuntime } from "../connection/runtime";

export const appTestEnvironment = createAppTestEnvironmentAtoms(connectionAtomRuntime);
