import { createFileRoute } from "@tanstack/react-router";

import { HostedEmptyState } from "../components/HostedEmptyState";
import { StartPage } from "../components/start/StartPage";
import { useEnvironments } from "../state/environments";

function StartRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }

  return <StartPage />;
}

export const Route = createFileRoute("/_chat/")({
  component: StartRouteView,
});
