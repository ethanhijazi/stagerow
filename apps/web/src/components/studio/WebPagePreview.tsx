import type { OutputPage } from "@t3tools/client-runtime/stagerow/outputs";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { ExternalLinkIcon, MonitorIcon, RotateCwIcon, SmartphoneIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useOpenAssetUrlState } from "../../assets/openAssetUrl";
import { useOpenInSystemBrowser } from "../../browser/useOpenInSystemBrowser";
import { cn } from "../../lib/utils";
import { BrowserDocumentFrame } from "../files/BrowserDocumentFrame";
import { FileSurfaceAction, FileSurfaceLoading } from "../files/fileSurfaceChrome";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { TestNotice, TestToolbar } from "./TestNotice";

/**
 * A page the team made, ready to use. It runs in a sandboxed frame with an origin of its own, and
 * its address serves only that page's folder, so it can reach neither the app nor other files.
 */
export function WebPagePreview({
  environmentId,
  workspaceRoot,
  page,
  pages,
  tabs,
  onSelect,
}: {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly page: OutputPage;
  readonly pages: ReadonlyArray<OutputPage>;
  readonly tabs: ReactNode;
  readonly onSelect: (path: string) => void;
}) {
  const gt = useGT();
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  const [reloads, setReloads] = useState(0);
  const { path } = page;
  const { assetUrl } = useOpenAssetUrlState(environmentId, {
    _tag: "draft-workspace-file",
    cwd: workspaceRoot,
    path,
  });
  const openInBrowser = useOpenInSystemBrowser(environmentId);
  const url = assetUrl._tag === "Success" ? assetUrl.url : null;
  return (
    <>
      <TestToolbar tabs={tabs}>
        {pages.length > 1 ? (
          <Select
            value={path}
            onValueChange={(next) => {
              if (next !== null) onSelect(next);
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-auto max-w-72 max-md:order-last max-md:w-full max-md:max-w-none"
              aria-label={gt`Page to show`}
            >
              <SelectValue>
                <span dir="ltr">{path}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {pages.map((other) => (
                <SelectItem key={other.path} value={other.path}>
                  <span dir="ltr">{other.path}</span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          <ToggleGroup
            aria-label={gt`Screen width`}
            className="me-2 max-md:hidden"
            value={[width]}
            onValueChange={([next]) => {
              if (next !== undefined) setWidth(next as "desktop" | "phone");
            }}
          >
            <Toggle value="desktop">
              <MonitorIcon />
              <T context="screen width of a web page">Desktop</T>
            </Toggle>
            <Toggle value="phone">
              <SmartphoneIcon />
              <T context="screen width of a web page">Phone</T>
            </Toggle>
          </ToggleGroup>
          <FileSurfaceAction
            label={gt`Reload page`}
            disabled={url === null}
            onPress={() => setReloads((count) => count + 1)}
          >
            <RotateCwIcon />
          </FileSurfaceAction>
          <FileSurfaceAction
            label={gt`Open in browser`}
            disabled={url === null}
            onPress={() => {
              if (url === null) return;
              void openInBrowser(url).catch((cause: unknown) =>
                toastManager.add({
                  type: "error",
                  title: gt`Could not open the page`,
                  description: cause instanceof Error ? cause.message : String(cause),
                }),
              );
            }}
          >
            <ExternalLinkIcon />
          </FileSurfaceAction>
        </div>
      </TestToolbar>
      {url !== null ? (
        <div
          className={cn(
            "flex min-h-0 flex-1 items-center justify-center",
            width === "phone" && "bg-muted/50 md:p-4",
          )}
        >
          <div
            className={cn(
              "flex size-full min-h-0 flex-col overflow-hidden",
              width === "phone" &&
                "md:max-h-[52.75rem] md:w-[24.375rem] md:rounded-2xl md:border md:shadow-lg",
            )}
          >
            <BrowserDocumentFrame
              src={url}
              title={path}
              pdf={false}
              documentId={path}
              documentKey={`${path}:${reloads}`}
            />
          </div>
        </div>
      ) : assetUrl._tag === "Failure" ? (
        <TestNotice
          title={gt`Could not open the page`}
          body={
            assetUrl.reason === "missing-file-access" ? (
              <T>You do not have permission to read files here.</T>
            ) : (
              <T>The page may have been moved or deleted, or the connection dropped.</T>
            )
          }
        >
          {null}
        </TestNotice>
      ) : (
        <FileSurfaceLoading />
      )}
    </>
  );
}

/** For a project whose pages all need a build or a server. Nothing of it is run here. */
export function PageNotReady({
  path,
  asked,
  asking,
  onAsk,
  children,
}: {
  readonly path: string | null;
  /** An agent is on it already. */
  readonly asked: boolean;
  readonly asking: boolean;
  /** Null where no agent can change the files, as in a copy of an earlier version's. */
  readonly onAsk: (() => void) | null;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <TestNotice
      title={gt`This web project can't open by itself yet`}
      body={
        <>
          {onAsk === null ? (
            <T>
              Its pages have to be put together by a program first, and what that program makes is
              not part of this copy.
            </T>
          ) : asked ? (
            <T>An agent is making a version that opens right here. It shows up when it is done.</T>
          ) : (
            <T>
              Its pages have to be put together by a program first. An agent can make a version that
              opens right here.
            </T>
          )}
          {path === null ? null : (
            <p dir="ltr" className="mt-2 font-mono text-xs wrap-anywhere">
              {path}
            </p>
          )}
        </>
      }
    >
      {asked || onAsk === null ? null : (
        <Button disabled={asking} onClick={onAsk}>
          <T>Ask an agent to do it</T>
        </Button>
      )}
      {children}
    </TestNotice>
  );
}
