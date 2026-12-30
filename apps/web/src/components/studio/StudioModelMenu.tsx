import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { T } from "gt-react";
import { XIcon } from "lucide-react";
import { Fragment } from "react";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
} from "../ui/menu";

export function StudioModelIcon({ entry }: { readonly entry: ProviderInstanceEntry }) {
  return (
    <ProviderInstanceIcon
      driverKind={entry.driverKind}
      displayName={entry.displayName}
      accentColor={entry.accentColor}
      acpRegistryAgentId={entry.acpRegistryAgentId}
      acpRegistryIconUrl={entry.acpRegistryIconUrl}
      badgeContent="none"
      size="compact"
    />
  );
}

/** Every connected model, for people who would rather pick than drag. */
export function StudioModelMenu({
  entries,
  onPick,
  onClear,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly onPick: (selection: ModelSelection) => void;
  readonly onClear?: (() => void) | undefined;
}) {
  return (
    <MenuPopup align="start" className="max-h-96 w-64">
      {entries.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-muted-foreground">
          <T>No models are connected. Add a provider in Settings.</T>
        </p>
      ) : null}
      {entries.map((entry) => (
        <MenuGroup key={entry.instanceId}>
          <MenuGroupLabel>{entry.displayName}</MenuGroupLabel>
          {entry.models.map((model) => (
            <MenuItem
              key={model.slug}
              onClick={() => onPick({ instanceId: entry.instanceId, model: model.slug })}
            >
              <StudioModelIcon entry={entry} />
              <MenuItemLabel>{model.name}</MenuItemLabel>
            </MenuItem>
          ))}
        </MenuGroup>
      ))}
      {onClear ? (
        <Fragment>
          <MenuSeparator />
          <MenuItem onClick={onClear}>
            <XIcon />
            <T>Remove model</T>
          </MenuItem>
        </Fragment>
      ) : null}
    </MenuPopup>
  );
}
