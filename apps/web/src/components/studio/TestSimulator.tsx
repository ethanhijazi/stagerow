import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type AppTestRun } from "@t3tools/contracts/appTest";
import { LOCAL_DEVICE_HOST_ID } from "@t3tools/contracts/device";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { deviceEnvironment, useDeviceState } from "../../state/device";
import { formatEnvironmentQueryError } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { DeviceLoadingView } from "../device/DeviceLoadingView";
import { DeviceSetup } from "../device/DeviceSetup";
import { DeviceWorkspace } from "../device/DeviceWorkspace";
import { trackUserDeviceOpen } from "../preview/agentOpenedPreviews";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { WizardPopup } from "../ui/wizard";

/** Attaches the simulator's screen while mounted, once per test. */
const openSimulatorAtom = Atom.family(
  (key: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly deviceId: string;
    readonly startedAt: string;
  }) =>
    Atom.make((get) =>
      Effect.suspend(() => {
        const { environmentId, threadId, deviceId } = key;
        const target = { hostId: LOCAL_DEVICE_HOST_ID, deviceId };
        // It shows here, so it must not also float over the orchestrator's chat.
        const untrack = trackUserDeviceOpen(environmentId, threadId, target);
        return deviceEnvironment.open
          .run(get.registry, { environmentId, input: { ...target, threadId, platform: "ios" } })
          .pipe(Effect.ensuring(Effect.sync(untrack)));
      }),
    ).pipe(Atom.withLabel(`studio-test-simulator:${key.deviceId}`)),
);
const NOT_OPENING = Atom.make(AsyncResult.initial<never, never>()).pipe(
  Atom.withLabel("studio-test-simulator:none"),
);

/** The live simulator a test opened its app in. */
export function TestSimulator({
  environmentId,
  environmentLabel,
  threadId,
  simulator,
  startedAt,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  /** Device sessions belong to a thread; the studio's is its orchestrator's. */
  readonly threadId: ThreadId | null;
  readonly simulator: NonNullable<AppTestRun["simulator"]>;
  readonly startedAt: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const { state, loaded, error: stateError, refresh } = useDeviceState(environmentId);
  const close = useAtomCommand(deviceEnvironment.close);
  const [closed, setClosed] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const usable = loaded && state.onboardingCompleted && state.hostStatus !== "disabled";
  const matches = (hostId: string, deviceId: string) =>
    hostId === LOCAL_DEVICE_HOST_ID && deviceId === simulator.id;
  const session = state.sessions.find(
    (candidate) => candidate.threadId === threadId && matches(candidate.hostId, candidate.deviceId),
  );
  const device = session && state.devices.find(({ hostId, id }) => matches(hostId, id));
  const opening =
    usable && !session && !closed && threadId !== null
      ? openSimulatorAtom({ environmentId, threadId, deviceId: simulator.id, startedAt })
      : NOT_OPENING;
  const opened = useAtomValue(opening);
  const openAgain = useAtomRefresh(opening);

  if (loaded && !usable)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <T>Your app is running</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              Turn on Devices to see and use the simulator here, also from another computer. Or open
              the Simulator app on <Var>{environmentLabel}</Var>.
            </T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => setSettingUp(true)}>
            <T>Turn on Devices</T>
          </Button>
        </EmptyContent>
        <Dialog open={settingUp} onOpenChange={setSettingUp}>
          <WizardPopup>
            <DeviceSetup environmentId={environmentId} state={state} />
          </WizardPopup>
        </Dialog>
      </Empty>
    );

  if (session && device) {
    const end = (shutdown: boolean) => {
      setClosed(true);
      void close({
        environmentId,
        input: {
          threadId: session.threadId,
          hostId: session.hostId,
          deviceId: session.deviceId,
          shutdown,
        },
      });
    };
    return (
      <div className="@container relative flex min-h-0 flex-1">
        <DeviceWorkspace
          environmentId={environmentId}
          device={device}
          hostLabel={environmentLabel}
          hostKind="local"
          hostDiagnostics={undefined}
          visible
          onClose={() => end(false)}
          onPowerOff={() => end(true)}
        />
      </div>
    );
  }

  if (closed)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <T>The simulator is closed</T>
          </EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" onClick={() => setClosed(false)}>
            <T>Show the simulator</T>
          </Button>
        </EmptyContent>
      </Empty>
    );

  const error =
    (loaded ? null : stateError) ??
    (AsyncResult.isFailure(opened) ? formatEnvironmentQueryError(opened.cause, m) : null);
  return (
    <DeviceLoadingView
      name={simulator.name}
      description={environmentLabel}
      stage="opening"
      message={error ?? gt`Opening device…`}
      error={error !== null}
    >
      {error === null ? null : (
        <Button size="sm" variant="outline" onClick={loaded ? openAgain : refresh}>
          <T>Retry</T>
        </Button>
      )}
    </DeviceLoadingView>
  );
}
