import { strict as assert } from "node:assert";
import test from "node:test";

import type { ConversationTurnItem } from "./conversationTypes";
import { presentTurnItems } from "./turnPresentation";

test("keeps chronological work together and extracts only a trailing answer", () => {
  const items: ConversationTurnItem[] = [
    { type: "thinking", id: "r-0", text: "inspect", streaming: false },
    { type: "assistant", id: "r-1", text: "I will check." },
    {
      type: "tool",
      activity: {
        callId: "call-1",
        name: "Read",
        summary: "Read file",
        state: "completed",
        text: "contents",
      },
    },
    {
      type: "agent-message",
      message: { id: "message-1", sender: "reviewer", text: "Looks good" },
    },
    { type: "assistant", id: "r-2", text: "Final answer" },
  ];

  const presentation = presentTurnItems(items);

  assert.equal(presentation.finalAssistant?.text, "Final answer");
  assert.deepEqual(
    presentation.workItems.map((item) => item.type),
    ["thinking", "assistant", "tool", "agent-message"],
  );
});

test("keeps all items as work when a turn has no trailing answer", () => {
  const items: ConversationTurnItem[] = [
    { type: "thinking", id: "r-0", text: "inspect", streaming: true },
    {
      type: "tool",
      activity: {
        callId: "call-1",
        name: "Read",
        summary: "Read file",
        state: "running",
        text: "",
      },
    },
  ];

  const presentation = presentTurnItems(items);

  assert.equal(presentation.finalAssistant, undefined);
  assert.equal(presentation.workItems.length, 2);
});
