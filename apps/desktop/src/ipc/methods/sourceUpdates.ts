import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as DesktopSourceUpdates from "../../updates/DesktopSourceUpdates.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const getAvailableSourceUpdate = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SOURCE_UPDATE_GET_AVAILABLE_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.sourceUpdates.getAvailable")(function* () {
    return yield* (yield* DesktopSourceUpdates.DesktopSourceUpdates).available;
  }),
});

export const applySourceUpdate = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SOURCE_UPDATE_APPLY_CHANNEL,
  payload: Schema.Void,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.sourceUpdates.apply")(function* () {
    return yield* (yield* DesktopSourceUpdates.DesktopSourceUpdates).updateAndRestart;
  }),
});
