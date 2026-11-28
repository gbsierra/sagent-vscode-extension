import type {
  SagentAgentSessionState,
  SagentSessionState,
} from "../../../shared/protocols/sagentProtocol";
import {
  parseSagentNativeRecords,
  parseSagentTeamAgent,
  parseSagentTeamState,
} from "../../../shared/protocols/sagentProtocol";

/** Parses the daemon's native session and journal state. */
export function parseNativeSessionState(
  response: Record<string, unknown>,
): SagentSessionState {
  const agent = parseSagentTeamAgent(response.agent);
  const team = isRecord(response.team) ? parseSagentTeamState(response.team) : undefined;
  return {
    open: response.open === true,
    path: optionalString(response.path),
    sessionId: optionalString(response.sessionId),
    tools: stringArray(response.tools),
    running: response.running === true,
    nativeRecords: parseSagentNativeRecords(response.records),
    ...(agent ? { agent } : {}),
    ...(team ? { team } : {}),
  };
}

export function parseNativeAgentSessionState(
  response: Record<string, unknown>,
): SagentAgentSessionState {
  const agent = parseSagentTeamAgent(response.agent);
  return {
    label: stringValue(response.label),
    sessionId: optionalString(response.sessionId),
    path: optionalString(response.path),
    nativeRecords: parseSagentNativeRecords(response.records),
    ...(agent ? { agent } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
