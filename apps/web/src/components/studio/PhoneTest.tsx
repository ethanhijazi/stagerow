import type { AppTestPhone, AppTestRun } from "@t3tools/contracts/appTest";
import { T, useGT, Var } from "gt-react";
import type { ReactNode } from "react";

import { TestNotice } from "./TestNotice";

/** The one thing to do before an app can go on the iPhone. */
export function PhoneSetupNotice({
  status,
  environmentLabel,
  children,
}: {
  readonly status: Exclude<AppTestPhone["status"], "ready">;
  readonly environmentLabel: string;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  switch (status) {
    case "not_connected":
      return (
        <TestNotice
          title={gt`Plug in your iPhone`}
          body={
            <T>
              Connect it with a cable to <Var>{environmentLabel}</Var>, the Mac this project is on,
              and unlock it. If the Mac or the iPhone asks to allow the connection, say yes.
            </T>
          }
        >
          {children}
        </TestNotice>
      );
    case "not_trusted":
      return (
        <TestNotice
          title={gt`Trust the Mac on your iPhone`}
          body={
            <T>
              Unlock your iPhone, tap Trust and type its passcode. If it does not ask, unplug it and
              plug it back in to <Var>{environmentLabel}</Var>.
            </T>
          }
        >
          {children}
        </TestNotice>
      );
    case "developer_mode_off":
      return (
        <TestNotice
          title={gt`Turn on Developer Mode`}
          body={
            <T>
              On the iPhone, open Settings, then Privacy & Security, scroll down to Developer Mode
              and turn it on. The iPhone restarts. Unlock it, confirm, then check again.
            </T>
          }
        >
          {children}
        </TestNotice>
      );
  }
}

/** What stopped the app on its way to the iPhone, and what to do about it. */
export function PhoneFailure({
  step,
  appPath,
  environmentLabel,
  testAgain,
  askAgent,
}: {
  readonly step: Exclude<
    NonNullable<AppTestRun["failure"]>["step"],
    "project" | "build" | "simulator" | "open"
  >;
  readonly appPath: string;
  readonly environmentLabel: string;
  readonly testAgain: ReactNode;
  readonly askAgent: ReactNode;
}) {
  const gt = useGT();
  switch (step) {
    case "no_team":
      return (
        <TestNotice
          title={gt`Choose who signs the app`}
          body={
            <>
              <T>
                Apple only allows signed apps on an iPhone. A free Apple account is enough. Open
                this project in Xcode on <Var>{environmentLabel}</Var>. Click its name at the top of
                the left sidebar, open Signing & Capabilities, and pick your name next to Team. If
                it is not there, choose Add an Account.
              </T>
              <p dir="ltr" className="mt-2 font-mono text-xs wrap-anywhere">
                {appPath}
              </p>
            </>
          }
        >
          {testAgain}
        </TestNotice>
      );
    case "app_id_taken":
      return (
        <TestNotice
          title={gt`Your app needs its own ID`}
          body={
            <T>
              Every iPhone app has an ID, and Apple says this one belongs to someone else. An agent
              can give your app a new one.
            </T>
          }
        >
          {askAgent}
          {testAgain}
        </TestNotice>
      );
    case "ios_missing":
      return (
        <TestNotice
          title={gt`Add iOS to Xcode`}
          body={
            <T>
              On <Var>{environmentLabel}</Var>, open Xcode, go to Settings, then Components, and
              press Get next to iOS. It is a download of several gigabytes.
            </T>
          }
        >
          {testAgain}
        </TestNotice>
      );
    case "app_limit":
      return (
        <TestNotice
          title={gt`Delete a test app from your iPhone`}
          body={
            <T>
              A free Apple account can keep 3 apps like this on an iPhone, and yours is full. Delete
              one you no longer need, then test again.
            </T>
          }
        >
          {testAgain}
        </TestNotice>
      );
    case "locked":
      return (
        <TestNotice
          title={gt`Unlock your iPhone`}
          body={
            <T>
              The iPhone was locked, so the app could not open. Unlock it, keep the screen on, then
              test again.
            </T>
          }
        >
          {testAgain}
        </TestNotice>
      );
    case "developer_not_trusted":
      return (
        <TestNotice
          title={gt`Allow the app on your iPhone`}
          body={
            <T>
              The app is installed, but the iPhone asks you to trust its developer first. That is
              you. On the iPhone, open Settings, General, then VPN & Device Management, tap your
              Apple account, then Trust. If it is not listed, tap the app's icon once and look
              again.
            </T>
          }
        >
          {testAgain}
        </TestNotice>
      );
  }
}
