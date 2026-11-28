import { useState, useEffect, type ReactElement } from "react";

import type { ModelSettingsSelectOption } from "../../../../src/shared/features/modelSettings/modelSettingsModel";

export function ModelSelectField({
  label,
  description,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly value: string;
  readonly options: readonly ModelSettingsSelectOption[];
  readonly onChange: (value: string) => void;
}): ReactElement {
  return (
    <label
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 text-xs"
      title={description}
    >
      <span className="font-medium">{label}</span>
      <select
        aria-label={label}
        className="col-span-2 min-h-7 w-full rounded border border-sagent-border bg-sagent-input px-2 text-sagent-input-foreground focus-visible:outline-sagent-focus"
        disabled={options.length === 0}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ModelInputField({
  label,
  description,
  value,
  placeholder,
  hint,
  onChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly hint?: string;
  readonly onChange: (value: string) => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const handleCommit = (): void => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) {
      onChange(trimmed);
    }
  };

  return (
    <div
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 text-xs"
      title={description}
    >
      <span className="font-medium text-sagent-foreground">{label}</span>
      <div className="col-span-2 flex items-center gap-1.5">
        <input
          aria-label={label}
          type="text"
          className="min-h-7 flex-1 rounded border border-sagent-border bg-sagent-input px-2 text-xs text-sagent-input-foreground focus-visible:outline-sagent-focus"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleCommit();
            }
          }}
          onBlur={handleCommit}
        />
        {draft.trim() !== value && (
          <button
            type="button"
            className="min-h-7 rounded bg-sagent-primary px-2 text-xs font-medium text-sagent-primary-foreground hover:opacity-90"
            onClick={handleCommit}
          >
            Apply
          </button>
        )}
      </div>
      {hint && (
        <span className="col-span-2 text-[10px] text-sagent-muted-foreground">
          {hint}
        </span>
      )}
    </div>
  );
}

export function ReadOnlyModelField({
  label,
  description,
  value,
}: {
  readonly label: string;
  readonly description: string;
  readonly value: string;
}): ReactElement {
  return (
    <div
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 text-xs"
      title={description}
    >
      <span className="font-medium">{label}</span>
      <output className="col-span-2 min-h-7 rounded border border-sagent-border bg-sagent-input px-2 py-1 text-sagent-input-foreground">
        {value}
      </output>
    </div>
  );
}
