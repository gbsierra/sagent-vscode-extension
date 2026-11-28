import type { ConversationAction } from "../../state/conversationStore";
import type {
  SagentFileChange,
  SagentNativeRecord,
  SagentToolStatus,
} from "../../../shared/protocols/sagentProtocol";

/**
 * Projects native records into this frontend's presentation actions. Completed
 * live responses and saved-session replay deliberately share this mapping.
 */
export function nativeRecordActions(
  records: readonly SagentNativeRecord[],
  agentLabel: string | undefined,
  identityPrefix = "native",
): ConversationAction[] {
  return records.flatMap((record, index) => nativeRecordAction(
    record,
    agentLabel,
    `${identityPrefix}-${index}`,
  ));
}

export function nativeRecordAction(
  record: SagentNativeRecord,
  agentLabel: string | undefined,
  identity: string,
): ConversationAction[] {
  const value = record.value;
  const category = record.category ?? legacyCategory(record.recordType);
  switch (category) {
    case "user-message":
      return [{
        type: "turn.started",
        text: stringValue(value.content),
        ...(stringProperty(value, "timestamp") ? { timestamp: value.timestamp as string } : {}),
        agentLabel,
      }];
    case "agent-message":
      return [
        { type: "turn.started", text: "", agentLabel },
        {
          type: "message.created",
          id: identity,
          kind: "agent",
          text: stringValue(value.content),
          ...(stringProperty(value, "sender") ? { sender: value.sender as string } : {}),
          ...(stringProperty(value, "recipient") ? { recipient: value.recipient as string } : {}),
          ...(stringProperty(value, "timestamp") ? { timestamp: value.timestamp as string } : {}),
          agentLabel,
        },
      ];
    case "assistant-message":
      return [{
        type: "assistant.completed",
        text: stringValue(value.content),
        recordId: identity,
        ...(stringProperty(value, "timestamp") ? { timestamp: value.timestamp as string } : {}),
        agentLabel,
      }];
    case "thinking":
      return [{
        type: "assistant.thinking.completed",
        text: stringValue(value.content) || stringValue(value.summary),
        recordId: identity,
        agentLabel,
      }];
    case "tool-call":
      if (record.native?.arrival) {
        return [];
      }
      return [{
        type: "tool.started",
        callId: record.native?.callId ?? stringValue(value.call_id),
        name: stringValue(value.name),
        summary: record.native?.summary ?? stringValue(value.name),
        ...(isRecord(value.arguments) ? { arguments: value.arguments } : {}),
        agentLabel,
      }];
    case "tool-result":
      return [toolResultAction(record, agentLabel)];
    default:
      return [];
  }
}

function toolResultAction(
  record: SagentNativeRecord,
  agentLabel: string | undefined,
): Extract<ConversationAction, { type: "tool.completed" }> {
  const value = record.value;
  const fileChange = nativeFileChange(record.recordType, value);
  const path = fileChange ? optionalString(value.path) : undefined;
  return {
    type: "tool.completed",
    callId: record.native?.callId ?? stringValue(value.call_id),
    text: record.native?.text ?? "",
    isError: value.is_error === true,
    state: toolStatus(value),
    ...(path ? { path } : {}),
    ...(fileChange ? { fileChange } : {}),
    agentLabel,
  };
}

function toolStatus(value: Record<string, unknown>): SagentToolStatus {
  if (value.stub === "pending") return "detached";
  if (value.stub === "cancelled") return "cancelled";
  return value.is_error === true ? "failed" : "completed";
}

function nativeFileChange(
  recordType: string,
  value: Record<string, unknown>,
): SagentFileChange | undefined {
  if (recordType === "FileWriteResult") {
    return {
      kind: "write",
      ...(typeof value.content === "string" ? { content: value.content } : {}),
    };
  }
  if (recordType !== "FileEditResult" || !Array.isArray(value.edits)) {
    return undefined;
  }
  return {
    kind: "edit",
    edits: value.edits.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      return [{
        ...(typeof entry.before === "string" ? { before: entry.before } : {}),
        ...(typeof entry.after === "string" ? { after: entry.after } : {}),
        ...(typeof entry.start === "number" ? { start: entry.start } : {}),
        ...(typeof entry.count === "number" ? { count: entry.count } : {}),
      }];
    }),
  };
}

function legacyCategory(recordType: string): SagentNativeRecord["category"] {
  switch (recordType) {
    case "UserMessage": return "user-message";
    case "AgentToAgentMessage": return "agent-message";
    case "AssistantMessage": return "assistant-message";
    case "Thinking": return "thinking";
    case "ToolCall": return "tool-call";
    default: return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function stringProperty(
  value: Record<string, unknown>,
  property: string,
): boolean {
  return typeof value[property] === "string";
}
