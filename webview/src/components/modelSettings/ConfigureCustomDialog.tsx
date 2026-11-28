import { useState, useEffect, type ReactElement } from "react";
import type { CustomProviderConfig } from "../../../../src/shared/features/modelSettings/modelSettingsContract";
import { Button } from "../primitives/Button";
import { Icon } from "../primitives/Icon";
import { ModelDialog } from "./ModelDialog";

interface Preset {
  readonly label: string;
  readonly baseUrl: string;
  readonly model: string;
}

const PRESETS: readonly Preset[] = [
  {
    label: "Experiential Labs",
    baseUrl: "https://api.experientiallabs.ai/v1",
    model: "claude-fable-5.2",
  },
  {
    label: "Local (Ollama)",
    baseUrl: "http://localhost:11434/v1",
    model: "llama3.2",
  },
  {
    label: "Local (vLLM)",
    baseUrl: "http://localhost:8000/v1",
    model: "default",
  },
  {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "anthropic/claude-3.5-sonnet",
  },
];

export function ConfigureCustomDialog({
  open,
  anchor,
  customConfig,
  currentModel,
  onSave,
  onClose,
}: {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly customConfig?: CustomProviderConfig;
  readonly currentModel?: string;
  readonly onSave: (config: { baseUrl: string; apiKey?: string; model?: string }) => void;
  readonly onClose: () => void;
}): ReactElement {
  const [baseUrl, setBaseUrl] = useState(customConfig?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [model, setModel] = useState(
    customConfig?.model || (currentModel && currentModel !== "custom-1.0" && currentModel !== "default" ? currentModel : ""),
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setBaseUrl(customConfig?.baseUrl ?? "");
      setApiKey("");
      setModel(
        customConfig?.model || (currentModel && currentModel !== "custom-1.0" && currentModel !== "default" ? currentModel : ""),
      );
      setValidationError(null);
    }
  }, [open, customConfig, currentModel]);

  const handleApplyPreset = (preset: Preset): void => {
    setBaseUrl(preset.baseUrl);
    setModel(preset.model);
    setValidationError(null);
  };

  const handleSave = (): void => {
    const trimmedUrl = baseUrl.trim();
    if (!trimmedUrl) {
      setValidationError("Base URL is required.");
      return;
    }
    try {
      // Basic URL format validation
      new URL(trimmedUrl);
    } catch {
      setValidationError("Please enter a valid URL (e.g. https://api.experientiallabs.ai/v1).");
      return;
    }

    setValidationError(null);
    onSave({
      baseUrl: trimmedUrl,
      apiKey: apiKey.trim() ? apiKey.trim() : undefined,
      model: model.trim() ? model.trim() : undefined,
    });
    onClose();
  };

  return (
    <ModelDialog
      anchor={anchor}
      ariaLabel="Configure Custom Provider"
      open={open}
      onClose={onClose}
    >
      <section
        aria-label="Custom OpenAI-Compatible Provider Setup"
        className="flex w-[380px] max-w-[calc(100vw-20px)] flex-col gap-3 p-3.5 text-xs"
      >
        <header className="flex items-center justify-between border-b border-sagent-border pb-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-sagent-foreground text-sm">
            <Icon name="link" className="text-sagent-primary" />
            <span>Custom OpenAI Provider</span>
          </div>
          <Button
            aria-label="Close"
            className="!h-6 !min-h-6 !w-6 !p-0"
            onClick={onClose}
            variant="ghost"
          >
            <Icon name="close" />
          </Button>
        </header>

        {/* Quick Presets */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-sagent-muted-foreground">Quick Presets:</span>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className="rounded border border-sagent-border/70 bg-sagent-input/60 px-2 py-0.5 text-[11px] font-medium text-sagent-foreground transition-colors hover:border-sagent-primary hover:bg-sagent-primary/10"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Form Fields */}
        <div className="flex flex-col gap-3">
          {/* Base URL */}
          <div className="flex flex-col gap-1">
            <label htmlFor="custom-base-url" className="font-medium text-sagent-foreground">
              Base URL <span className="text-red-400">*</span>
            </label>
            <input
              id="custom-base-url"
              type="url"
              className="min-h-7 rounded border border-sagent-border bg-sagent-input px-2 font-mono text-xs text-sagent-input-foreground focus-visible:outline-sagent-focus"
              placeholder="https://api.experientiallabs.ai/v1"
              value={baseUrl}
              onChange={(e) => {
                setBaseUrl(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
            />
            <span className="text-[10px] text-sagent-muted-foreground">
              Endpoint root (e.g. Experiential Labs, vLLM, Ollama, OpenRouter).
            </span>
          </div>

          {/* API Key */}
          <div className="flex flex-col gap-1">
            <label htmlFor="custom-api-key" className="font-medium text-sagent-foreground">
              API Key {customConfig?.hasApiKey && <span className="text-green-400 font-normal">(Configured)</span>}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="custom-api-key"
                type={showApiKey ? "text" : "password"}
                className="min-h-7 flex-1 rounded border border-sagent-border bg-sagent-input px-2 font-mono text-xs text-sagent-input-foreground focus-visible:outline-sagent-focus"
                placeholder={
                  customConfig?.hasApiKey
                    ? "•••••••••••• (Leave blank to keep existing)"
                    : "Enter API key (optional for local models)"
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSave();
                }}
              />
              <Button
                aria-label={showApiKey ? "Hide API key" : "Show API key"}
                className="!h-7 !min-h-7 !w-7 !p-0 flex-shrink-0"
                onClick={() => setShowApiKey(!showApiKey)}
                variant="secondary"
                title={showApiKey ? "Hide key" : "Show key"}
              >
                <Icon name={showApiKey ? "eye-closed" : "eye"} className="!text-[13px]" />
              </Button>
            </div>
            <span className="text-[10px] text-sagent-muted-foreground">
              Saved securely to local config (~/.config/rekursiv-ai/secrets/custom.json).
            </span>
          </div>

          {/* Model ID */}
          <div className="flex flex-col gap-1">
            <label htmlFor="custom-model-id" className="font-medium text-sagent-foreground">
              Model ID
            </label>
            <input
              id="custom-model-id"
              type="text"
              className="min-h-7 rounded border border-sagent-border bg-sagent-input px-2 font-mono text-xs text-sagent-input-foreground focus-visible:outline-sagent-focus"
              placeholder="e.g. claude-fable-5.2"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
            />
            <span className="text-[10px] text-sagent-muted-foreground">
              The exact wire model ID passed to the endpoint.
            </span>
          </div>
        </div>

        {/* Validation Error */}
        {validationError && (
          <div className="rounded bg-red-500/15 p-2 text-[11px] text-red-400">
            {validationError}
          </div>
        )}

        {/* Action Buttons */}
        <footer className="mt-1 flex items-center justify-end gap-2 border-t border-sagent-border pt-2.5">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave}>
            Save & Connect
          </Button>
        </footer>
      </section>
    </ModelDialog>
  );
}
