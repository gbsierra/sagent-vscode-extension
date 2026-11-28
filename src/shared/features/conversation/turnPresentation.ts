import type { ConversationTurnItem } from "./conversationTypes";

export type TurnPresentation = {
  finalAssistant?: Extract<ConversationTurnItem, { type: "assistant" }>;
  workItems: ConversationTurnItem[];
};

/**
 * Present a trailing assistant record as the answer. Earlier assistant records
 * are narration and remain beside the reasoning and actions they accompanied.
 */
export function presentTurnItems(
  items: readonly ConversationTurnItem[],
): TurnPresentation {
  const last = items[items.length - 1];
  if (last?.type === "assistant" && last.text.trim()) {
    return {
      finalAssistant: last,
      workItems: items.slice(0, -1),
    };
  }
  return { workItems: [...items] };
}
