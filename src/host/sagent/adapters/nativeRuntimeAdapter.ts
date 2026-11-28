import type { ConversationAction } from "../../state/conversationStore";
import { nativeRecordActions } from "./nativeRecordAdapter";
import type {
  SagentEvent,
  SagentNativeRecord,
} from "../../../shared/protocols/sagentProtocol";
import type { RuntimeActivityEvent } from "../../../shared/features/runtimeActivity/runtimeActivityModel";

type NativeValue = {
  type?: unknown;
  [key: string]: unknown;
};

/**
 * Adapts Sagent's native runtime vocabulary to VS Code's conversation model.
 *
 * Sagent owns execution and records. This module owns only the presentation
 * mapping needed by this frontend; another UI can map the same native events
 * to its own view model.
 */
export function nativeRuntimeActions(
  event: SagentEvent,
  responseId?: string,
): ConversationAction[] {
  const value = recordValue(event.value);
  const label = typeof event.agentLabel === "string" ? event.agentLabel : undefined;
  const identity = `event-${event.sequence ?? event.eventType ?? "native"}`;
  switch (event.eventType) {
    case "ModelCallStarted": {
      const model = nonEmptyText(value.model);
      const provider = nonEmptyText(value.provider);
      return model
        ? [{
            type: "turn.model.selected",
            modelIdentity: { model, ...(provider ? { provider } : {}) },
            agentLabel: label,
          }]
        : [];
    }
    case "ModelResponsePartial":
      return [{
        type: "assistant.delta",
        text: textValue(value.text),
        ...(responseId
          ? { recordId: `${responseId}-${numberValue(value.record) ?? 0}` }
          : {}),
        agentLabel: label,
      }];
    case "ModelResponseThinking":
      return [{
        type: "assistant.thinking",
        text: textValue(value.text),
        ...(responseId
          ? { recordId: `${responseId}-${numberValue(value.record) ?? 0}` }
          : {}),
        agentLabel: label,
      }];
    case "ToolCallStarted": {
      const call = recordValue(value.call);
      const summary = event.native
        ?? (typeof value.title === "string" && value.title
          ? { summary: value.title }
          : undefined);
      return nativeRecordActions([{
        recordType: "ToolCall",
        category: "tool-call",
        value: call,
        ...(summary ? { native: summary } : {}),
      }], label, identity);
    }
    case "ToolResultStreamed": {
      const result = recordValue(value.result);
      return nativeRecordActions([{
        recordType: nativeType(result) ?? "ToolResult",
        category: "tool-result",
        value: result,
        native: event.native ?? { text: legacyStreamedToolResultText(result) },
      }], label, identity);
    }
    case "ModelResponseComplete": {
      const records = event.records ?? legacyResponseRecords(recordValue(value.response));
      return nativeRecordActions(records, label, responseId ?? identity);
    }
    case "ModelResponseCancelled":
      return [];
    case "ModelResponseError":
      return [{
        type: "turn.failed",
        message: textValue(recordValue(value.exception).message),
        agentLabel: label,
      }];
    case "ModelCallSuspended":
      return [{ type: "status.changed", text: "Waiting to retry…", agentLabel: label }];
    case "Halt":
      return [{ type: "turn.cancelled", agentLabel: label }];
    case "AgentIdle":
      return [{ type: "turn.completed", agentLabel: label }];
    default:
      return directRecordActions(event, value, label, identity);
  }
}

/**
 * Project native runtime facts into the separate activity presentation.
 * AgentIdle and Halt use the same native lifecycle boundaries as conversation
 * state; ModelResponseComplete and ModelResponseCancelled do not end a turn.
 */
export function nativeRuntimeActivityEvent(
  event: SagentEvent,
  responseId?: string,
): RuntimeActivityEvent | undefined {
  const value = recordValue(event.value);
  const agentLabel = typeof event.agentLabel === "string" ? event.agentLabel : undefined;
  const toolAction = nativeRuntimeActions(event, responseId).find(
    (action) => action.type === "tool.started" || action.type === "tool.completed",
  );
  if (toolAction?.type === "tool.started") {
    return {
      type: "tool.started",
      callId: toolAction.callId,
      name: toolAction.name,
      summary: toolAction.summary,
      ...(toolAction.arguments ? { arguments: toolAction.arguments } : {}),
      ...(toolAction.agentLabel ? { agentLabel: toolAction.agentLabel } : {}),
    };
  }
  if (toolAction?.type === "tool.completed") {
    return {
      type: "tool.completed",
      callId: toolAction.callId,
      status: toolAction.state,
      text: toolAction.text,
      isError: toolAction.isError,
      ...(toolAction.path ? { path: toolAction.path } : {}),
      ...(toolAction.agentLabel ? { agentLabel: toolAction.agentLabel } : {}),
    };
  }
  switch (event.eventType) {
    case "ModelCallStarted":
      return { type: "status.changed", status: "working", text: "Working…", phase: "thinking", agentLabel };
    case "ModelCallSuspended": {
      const exception = recordValue(value.exception);
      return {
        type: "retry.waiting",
        attempt: numberValue(value.attempt) ?? 0,
        until: numberValue(value.until) ?? 0,
        message: textValue(exception.message) || "Waiting to retry…",
        agentLabel,
      };
    }
    case "CompactStarted":
      return { type: "compaction.started", agentLabel };
    case "CompactComplete":
      return {
        type: "compaction.completed",
        tokenBefore: numberValue(value.token_before) ?? 0,
        tokenAfter: numberValue(value.token_after) ?? 0,
        payloadEntries: numberValue(value.payload_entries) ?? 0,
        fallbackReason: textValue(value.fallback_reason),
        preservedTailCount: numberValue(value.preserved_tail_count) ?? 0,
        agentLabel,
      };
    case "CompactFailed": {
      const exception = recordValue(value.exception);
      return {
        type: "compaction.failed",
        message: textValue(exception.message) || "Session compaction failed",
        tapeLength: numberValue(value.tape_len) ?? 0,
        agentLabel,
      };
    }
    case "StatusChanged":
      return {
        type: "status.changed",
        status: "notice",
        text: textValue(value.text),
        agentLabel,
      };
    case "AgentIdle":
      return { type: "turn.completed", agentLabel };
    case "Halt":
      return { type: "turn.cancelled", agentLabel };
    case "ModelResponseError":
      return {
        type: "turn.failed",
        message: textValue(recordValue(value.exception).message),
        agentLabel,
      };
    default:
      return undefined;
  }
}

function directRecordActions(
  event: SagentEvent,
  value: NativeValue,
  agentLabel: string | undefined,
  identity: string,
): ConversationAction[] {
  if (!event.category || ![
    "user-message",
    "agent-message",
    "assistant-message",
    "thinking",
    "tool-call",
    "tool-result",
  ].includes(event.category)) {
    return [];
  }
  return nativeRecordActions([{
    recordType: event.eventType ?? "NativeRecord",
    category: event.category,
    value,
    ...(event.native ? { native: event.native } : {}),
  }], agentLabel, identity);
}

function legacyResponseRecords(response: NativeValue): SagentNativeRecord[] {
  if (!Array.isArray(response.records)) return [];
  return response.records.flatMap((record): SagentNativeRecord[] => {
    const value = recordValue(record);
    const recordType = nativeType(value);
    return recordType ? [{ recordType, value }] : [];
  });
}

function recordValue(value: unknown): NativeValue {
  return isRecord(value) ? value : {};
}

function nativeType(value: NativeValue): string | undefined {
  if (typeof value.type === "string") return value.type;
  const objectType = value["py/object"];
  if (typeof objectType !== "string") return undefined;
  return objectType.split(".").pop();
}

function isRecord(value: unknown): value is NativeValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function legacyStreamedToolResultText(result: NativeValue): string {
  if (typeof result.text === "string") return result.text;
  if (typeof result.content === "string") return result.content;
  return result.stub === "cancelled" ? "Tool cancelled" : "Tool completed";
}
