import type { ReactElement } from "react";

import type {
  ModelSettingsAction,
  ModelSettingsPanelContract,
  ModelSettingsScope,
  ModelSettingName,
} from "../../../../src/shared/features/modelSettings/modelSettingsContract";
import {
  createModelSettingsViewModel,
  type ModelSettingsControl,
} from "../../../../src/shared/features/modelSettings/modelSettingsModel";
import { Button } from "../primitives/Button";
import { Icon } from "../primitives/Icon";
import { ModelInputField, ModelSelectField } from "./ModelFields";

/**
 * Presentation-only model settings panel. Sagent supplies every option and
 * current value; actions are intents for the extension host to route through
 * a future Sagent-owned settings operation.
 */
export function ModelSettingsPanel({
  snapshot,
  onOpenAddProvider,
  onConfigureCustom,
  onAction,
  onClose,
}: ModelSettingsPanelContract & {
  readonly onOpenAddProvider?: (anchor: HTMLElement) => void;
  readonly onConfigureCustom?: () => void;
  readonly onClose?: () => void;
}): ReactElement {
  const view = createModelSettingsViewModel(snapshot);

  if (view.status === "loading") {
    return <PanelMessage message="Loading Sagent model settings…" />;
  }

  if (view.status === "error") {
    return (
      <section
        aria-label="Sagent model settings error"
        className="flex flex-col gap-2 p-3 text-sm"
        role="alert"
      >
        <span className="text-[var(--vscode-errorForeground)]">
          {view.errorMessage ?? "Sagent model settings could not be loaded."}
        </span>
        <Button
          className="self-start"
          onClick={() => onAction({ type: "refresh" })}
        >
          <Icon name="refresh" />
          Retry
        </Button>
      </section>
    );
  }

  const renderControl = (control: ModelSettingsControl): ReactElement => (
    <SettingsControl
      key={control.name}
      control={control}
      onChange={(value) =>
        onAction({
          type: "set-setting",
          scope: view.selectedScope,
          name: control.name,
          value: settingValue(control.name, value),
        })
      }
    />
  );

  return (
    <section
      aria-label="Sagent model capabilities"
      className="flex w-[350px] max-w-[calc(100vw-20px)] min-w-0 flex-col gap-3 p-3.5"
    >
      <header className="flex items-start justify-end gap-2">
        <div className="flex items-center gap-1">
          <Button
            aria-label="Refresh Sagent model settings"
            className="!h-6 !min-h-6 !w-6 !p-0 translate-y-1"
            onClick={() => onAction({ type: "refresh" })}
            title="Refresh model settings"
            variant="ghost"
          >
            <Icon name="refresh" />
          </Button>
          {onClose && (
            <Button
              aria-label="Close model settings"
              className="!h-6 !min-h-6 !w-6 !p-0 translate-y-1"
              onClick={onClose}
              title="Close model settings"
              variant="ghost"
            >
              <Icon name="close" />
            </Button>
          )}
        </div>
      </header>

      {view.availableScopes.length > 1 && (
        <ModelSelectField
          label="Apply to"
          description="Choose whether changes affect the live agent or future sessions."
          value={view.selectedScope}
          options={view.availableScopes.map((scope) => ({
            value: scope,
            label: scope === "current-agent" ? "Current agent" : "New-session default",
          }))}
          onChange={(value) =>
            onAction({
              type: "select-scope",
              scope: value as ModelSettingsScope,
            })
          }
        />
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="sagent-provider-select" className="text-xs font-medium text-sagent-foreground">
          Provider
        </label>
        <div className="flex items-center gap-1.5">
          <select
            id="sagent-provider-select"
            aria-label="Provider"
            className="min-h-7 flex-1 rounded border border-sagent-border bg-sagent-input px-2 text-xs text-sagent-input-foreground focus-visible:outline-sagent-focus"
            disabled={view.providerOptions.length === 0}
            onChange={(event) =>
              onAction({ type: "select-provider", scope: view.selectedScope, provider: event.currentTarget.value })
            }
            value={snapshot.provider.currentProvider}
            title="Sagent's configured providers ready to serve models."
          >
            {view.providerOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {onOpenAddProvider && (
            <Button
              aria-label="Add or configure more providers"
              className="!h-7 !min-h-7 !w-7 !p-0 flex-shrink-0"
              onClick={(e) => onOpenAddProvider(e.currentTarget)}
              title="Configure more providers (Subscriptions, API Keys, Local)"
              variant="secondary"
            >
              <Icon name="add" className="!text-[14px]" />
            </Button>
          )}
        </div>
        <span className="text-[10px] text-sagent-muted-foreground">
          Configured providers ready to serve models. Click '+' to configure more providers.
        </span>
      </div>
        {snapshot.provider.currentProvider === "acp" && (
          <ModelSelectField
            label="ACP Agent"
            description="ACP harness or agent server (e.g. Google Antigravity)."
            value={snapshot.provider.currentAcpServer || "agy"}
            options={view.acpServerOptions}
            onChange={(server) =>
              onAction({ type: "select-acp-server", scope: view.selectedScope, server })
            }
          />
        )}
        {snapshot.provider.currentProvider === "custom" && (
          <div className="flex flex-col gap-2 rounded border border-sagent-border/70 bg-sagent-input/40 p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-sagent-foreground">
                <Icon name="link" className="text-sagent-primary" />
                <span>Custom Endpoint</span>
              </div>
              {onConfigureCustom && (
                <Button
                  variant="secondary"
                  className="!h-6 !min-h-6 !px-2 !py-0 text-[11px]"
                  onClick={onConfigureCustom}
                >
                  <Icon name="edit" className="!text-[11px]" />
                  Configure
                </Button>
              )}
            </div>
            <div className="flex flex-col gap-1 text-[11px] text-sagent-muted-foreground font-mono">
              <div className="truncate">
                <span className="text-sagent-foreground font-sans">URL: </span>
                {snapshot.provider.customConfig?.baseUrl ? (
                  <span title={snapshot.provider.customConfig.baseUrl}>
                    {snapshot.provider.customConfig.baseUrl}
                  </span>
                ) : (
                  <span className="text-amber-400 font-sans">Not configured</span>
                )}
              </div>
              <div>
                <span className="text-sagent-foreground font-sans">API Key: </span>
                {snapshot.provider.customConfig?.hasApiKey ? (
                  <span className="text-green-400 font-sans">Configured (••••••••)</span>
                ) : (
                  <span className="font-sans text-sagent-muted-foreground">None</span>
                )}
              </div>
            </div>
          </div>
        )}
        {snapshot.provider.currentProvider === "custom" ? (
          <ModelInputField
            label="Model ID"
            description="Exact model ID offered by your custom gateway/endpoint."
            value={snapshot.model.currentModel}
            placeholder="e.g. claude-fable-5.2"
            hint="Enter the exact wire model name from your endpoint or provider."
            onChange={(model) =>
              onAction({ type: "select-model", scope: view.selectedScope, model })
            }
          />
        ) : (
          <ModelSelectField
            label="Model"
            description="Exact model ID offered by the selected provider."
            value={snapshot.model.currentModel}
            options={view.modelOptions}
            onChange={(model) =>
              onAction({ type: "select-model", scope: view.selectedScope, model })
            }
          />
        )}

      {snapshot.usage && (
        <div className="flex flex-col gap-1.5 rounded border border-sagent-border/60 bg-[var(--vscode-sideBar-background,#1e1e1e)]/40 p-2.5 text-xs">
          <div className="flex items-center justify-between font-semibold text-sagent-foreground">
            <span>Subscription & Quota</span>
            <span className="rounded bg-sagent-secondary/30 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-sagent-muted-foreground">
              {snapshot.usage.provider}
            </span>
          </div>
          {snapshot.usage.account && (
            <div className="text-[11px] text-sagent-muted-foreground">
              Account: <span className="text-sagent-foreground">{snapshot.usage.account}</span>
            </div>
          )}
          {snapshot.usage.summary && (
            <div className="font-medium text-sagent-foreground">
              {snapshot.usage.summary}
            </div>
          )}
          {snapshot.usage.details && snapshot.usage.details.length > 0 && (
            <div className="mt-1 flex flex-col gap-1 border-t border-sagent-border/40 pt-1.5 text-[11px] text-sagent-muted-foreground">
              {snapshot.usage.details.map((detail, idx) => (
                <div key={idx} className="font-mono text-[10.5px]">
                  {detail}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {view.controls
          .filter((control) => !isAdvancedControl(control.name))
          .map(renderControl)}
        {view.controls.some((control) => isAdvancedControl(control.name)) && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs font-semibold text-sagent-muted-foreground">
              Advanced
            </summary>
            <div className="mt-2 flex flex-col gap-2">
              {view.controls
                .filter((control) => isAdvancedControl(control.name))
                .map(renderControl)}
            </div>
          </details>
        )}
      </div>

    </section>
  );
}

function isAdvancedControl(name: ModelSettingName): boolean {
  return name === "thinking.budget" || name === "thinking.output" || name === "service_tier";
}

function SettingsControl({
  control,
  onChange,
}: {
  readonly control: ModelSettingsControl;
  readonly onChange: (value: string) => void;
}): ReactElement {
  return (
    <ModelSelectField
      label={control.label}
      description={control.description}
      value={control.value}
      options={control.options}
      onChange={onChange}
    />
  );
}

function PanelMessage({ message }: { readonly message: string }): ReactElement {
  return (
    <section
      aria-label="Sagent model settings"
      className="p-3 text-sm text-sagent-muted-foreground"
      role="status"
    >
      {message}
    </section>
  );
}

function settingValue(
  name: ModelSettingName,
  value: string,
): string | number | boolean {
  if (name === "cache_ttl_sec") {
    return Number(value);
  }
  if (name === "manage_context_server_side") {
    return value === "true";
  }
  return value;
}
