import {
  reduceConversation,
  type ConversationAction,
} from "../../state/conversationStore";
import { nativeRecordAction } from "./nativeRecordAdapter";
import {
  createInitialConversationState,
  type ConversationModelIdentity,
  type ConversationTurn,
} from "../../../shared/features/conversation/conversationTypes";
import type { SagentNativeRecord } from "../../../shared/protocols/sagentProtocol";

export type NativeSessionProjection = {
  turns: ConversationTurn[];
  fileChanges: Array<Extract<ConversationAction, { type: "tool.completed" }>>;
};

/**
 * Replays Sagent's persisted journal records into the extension's view model.
 *
 * Persisted records and live records share nativeRecordAction(). This wrapper
 * supplies only replay-specific facts that are not journal records themselves:
 * visual turn IDs, effective TurnContext model identity, and native runtime idleness.
 */
export function projectNativeSession(
  records: readonly SagentNativeRecord[],
  options: { agentLabel: string; active: boolean },
): NativeSessionProjection {
  let state = {
    ...createInitialConversationState(),
    selectedAgentLabel: options.agentLabel,
  };
  let effectiveModelIdentity: ConversationModelIdentity | undefined;
  let turnNumber = 0;
  const fileChanges: NativeSessionProjection["fileChanges"] = [];

  for (const [index, record] of records.entries()) {
    if (record.recordType === "TurnContext") {
      const model = nonEmptyText(record.value.model_id)
        ?? nonEmptyText(record.value.model)
        ?? effectiveModelIdentity?.model;
      const provider = nonEmptyText(record.value.provider) ?? effectiveModelIdentity?.provider;
      if (model) {
        effectiveModelIdentity = {
          model,
          ...(provider ? { provider } : {}),
        };
        state = reduceConversation(state, {
          type: "turn.model.selected",
          modelIdentity: effectiveModelIdentity,
          agentLabel: options.agentLabel,
        });
      }
      continue;
    }

    const actions = nativeRecordAction(
      record,
      options.agentLabel,
      `record-${index}`,
    );
    for (const original of actions) {
      let action = original;
      if (action.type === "turn.started") {
        turnNumber += 1;
        action = {
          ...action,
          turnId: `turn-${turnNumber}`,
          ...(effectiveModelIdentity ? { modelIdentity: effectiveModelIdentity } : {}),
        };
      } else if (
        !state.activeTurnId
        && (action.type !== "tool.completed" || action.isError)
      ) {
        // Compacted windows can begin with retained output rather than input.
        // Preserve that visible output in an extension-owned presentation turn.
        state = reduceConversation(state, {
          type: "turn.started",
          text: "",
          turnId: `turn-${turnNumber}`,
          ...(effectiveModelIdentity ? { modelIdentity: effectiveModelIdentity } : {}),
          agentLabel: options.agentLabel,
        });
      }

      state = reduceConversation(state, action);
      if (action.type === "tool.completed" && action.path && action.fileChange) {
        fileChanges.push(action);
      }
    }
  }

  if (state.activeTurnId && !options.active) {
    state = reduceConversation(state, {
      type: "turn.completed",
      agentLabel: options.agentLabel,
    });
  }

  return {
    turns: state.turns.map(withoutLocalClock),
    fileChanges,
  };
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function withoutLocalClock(turn: ConversationTurn): ConversationTurn {
  const projected = { ...turn };
  delete projected.startedAtMs;
  delete projected.elapsedSeconds;
  return projected;
}
