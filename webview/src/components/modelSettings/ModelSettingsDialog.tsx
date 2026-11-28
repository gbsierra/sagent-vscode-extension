import type { ReactElement } from "react";

import type {
  ModelSettingsAction,
  ModelSettingsSnapshot,
} from "../../../../src/shared/features/modelSettings/modelSettingsContract";
import { ModelDialog } from "./ModelDialog";
import { ModelSettingsPanel } from "./ModelSettingsPanel";

export function ModelSettingsDialog({
  anchor,
  open,
  snapshot,
  onOpenAddProvider,
  onConfigureCustom,
  onAction,
  onClose,
}: {
  readonly anchor: HTMLElement | null;
  readonly open: boolean;
  readonly snapshot: ModelSettingsSnapshot;
  readonly onOpenAddProvider?: (anchor: HTMLElement) => void;
  readonly onConfigureCustom?: () => void;
  readonly onAction: (action: ModelSettingsAction) => void;
  readonly onClose: () => void;
}): ReactElement {
  return (
    <ModelDialog
      anchor={anchor}
      ariaLabel="Sagent model capabilities"
      open={open}
      onClose={onClose}
    >
      <ModelSettingsPanel
        snapshot={snapshot}
        onOpenAddProvider={onOpenAddProvider}
        onConfigureCustom={onConfigureCustom}
        onAction={onAction}
        onClose={onClose}
      />
    </ModelDialog>
  );
}
