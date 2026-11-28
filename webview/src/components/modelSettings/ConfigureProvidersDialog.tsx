import { useState, type ReactElement } from "react";
import type { ProviderRegistryEntry } from "../../../../src/shared/features/modelSettings/modelSettingsContract";
import { Button } from "../primitives/Button";
import { Icon } from "../primitives/Icon";
import { ModelDialog } from "./ModelDialog";

export function ConfigureProvidersDialog({
  open,
  anchor,
  allProviders = [],
  currentProvider,
  onSelectProvider,
  onConfigureCustom,
  onClose,
}: {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly allProviders?: readonly ProviderRegistryEntry[];
  readonly currentProvider: string;
  readonly onSelectProvider: (provider: string) => void;
  readonly onConfigureCustom?: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const [activeCategory, setActiveCategory] = useState<"subscription" | "api" | "local">("subscription");

  const categories = [
    { id: "subscription", label: "Subscriptions" },
    { id: "api", label: "API Keys" },
    { id: "local", label: "Local Models" },
  ] as const;

  const currentList = allProviders.filter((p) => p.category === activeCategory);

  return (
    <ModelDialog
      anchor={anchor}
      ariaLabel="Configure Providers"
      open={open}
      onClose={onClose}
    >
      <section
        aria-label="Configure Sagent Providers"
        className="flex w-[380px] max-w-[calc(100vw-20px)] flex-col gap-3 p-3.5 text-xs"
      >
        <header className="flex items-center justify-between border-b border-sagent-border pb-2">
          <div className="flex items-center gap-1.5 font-semibold text-sagent-foreground">
            <Icon name="add" className="text-sagent-primary" />
            <span>Configure Providers</span>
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

        {/* Category Tabs: Subscriptions | API Keys | Local */}
        <div className="flex rounded border border-sagent-border/60 bg-sagent-input p-0.5">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`flex-1 rounded py-1 text-center font-medium transition-colors ${
                activeCategory === cat.id
                  ? "bg-sagent-primary text-sagent-primary-foreground shadow-sm"
                  : "text-sagent-muted-foreground hover:text-sagent-foreground"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Provider List */}
        <div className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
          {currentList.length === 0 ? (
            <div className="py-4 text-center text-sagent-muted-foreground">
              No providers in this category.
            </div>
          ) : (
            currentList.map((p) => {
              const isSelected = p.name === currentProvider;
              const handleSelect = (): void => {
                if (p.name === "custom" && onConfigureCustom) {
                  onConfigureCustom();
                } else {
                  onSelectProvider(p.name);
                  onClose();
                }
              };
              return (
                <div
                  key={p.name}
                  role="button"
                  tabIndex={0}
                  onClick={handleSelect}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleSelect();
                    }
                  }}
                  className={`flex cursor-pointer flex-col gap-1 rounded border p-2 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-sagent-focus ${
                    isSelected
                      ? "border-sagent-primary bg-sagent-primary/10"
                      : "border-sagent-border/60 hover:border-sagent-border hover:bg-sagent-secondary/20"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sagent-foreground">{p.displayName}</span>
                    <div className="flex items-center gap-1.5">
                      {p.isConfigured ? (
                        <span className="flex items-center gap-1 rounded bg-green-500/20 px-1.5 py-0.5 text-[10px] font-medium text-green-400">
                          <Icon name="check" className="!text-[10px]" /> Connected
                        </span>
                      ) : (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                          Setup needed
                        </span>
                      )}
                      {p.name === "custom" && (
                        <span className="rounded bg-sagent-primary/20 px-1.5 py-0.5 text-[10px] font-medium text-sagent-primary">
                          Configure
                        </span>
                      )}
                    </div>
                  </div>
                  {p.authHint && (
                    <div className="rounded bg-sagent-input/80 px-1.5 py-1 text-[11px] text-sagent-muted-foreground">
                      {p.authHint}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </ModelDialog>
  );
}
