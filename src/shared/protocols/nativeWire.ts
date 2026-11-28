/** Shared guards for values crossing the native Sagent wire boundary. */

export type NativeValue = Record<string, unknown>;

export function isRecord(value: unknown): value is NativeValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordValue(value: unknown): NativeValue {
  return isRecord(value) ? value : {};
}

export function nativeType(value: NativeValue): string | undefined {
  if (typeof value.type === "string") return value.type;
  const objectType = value["py/object"];
  if (typeof objectType !== "string") return undefined;
  return objectType.split(".").pop();
}

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}
