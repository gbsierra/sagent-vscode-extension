import test from "node:test";
import assert from "node:assert/strict";

import { parseSagentTeamAgent } from "../../../shared/protocols/sagentProtocol";
import { parseNativeSessionState } from "./nativeSessionAdapter";

test("parses Sagent's native journal records", () => {
  const state = parseNativeSessionState({
    open: true,
    sessionId: "session-1",
    records: [
      { recordType: "UserMessage", value: { type: "UserMessage", content: "fix it", context_id: 2 } },
      { recordType: "ToolCall", value: { type: "ToolCall", call_id: "call-1", name: "Edit", context_id: 2 } },
      {
        recordType: "FileEditResult",
        category: "tool-result",
        native: { text: "changed", callId: "call-1", arrival: true },
        value: { type: "FileEditResult", call_id: "call-1", content: "changed" },
      },
      { recordType: "AssistantMessage", value: { type: "AssistantMessage", content: "fixed", context_id: 2 } },
    ],
  });

  assert.equal(state.nativeRecords.length, 4);
  assert.equal(state.nativeRecords[0]?.recordType, "UserMessage");
  assert.equal(state.nativeRecords[2]?.category, "tool-result");
  assert.equal(state.nativeRecords[2]?.native?.text, "changed");
  assert.equal(state.nativeRecords[2]?.native?.callId, "call-1");
  assert.equal(state.nativeRecords[2]?.native?.arrival, true);
});

test("keeps Sagent dispatch idleness separate from foreground activity", () => {
  const agent = parseSagentTeamAgent({
    label: "Agent",
    children: [],
    persistent: false,
    running: false,
    tools: [],
    owedReplies: {},
    runtime: {
      idle: false,
      busy: false,
      waitingForInput: true,
      acceptsUserDispatch: true,
      acceptsDeferredDispatch: true,
      modelCall: false,
      compacting: false,
      cohortSize: 0,
      runningTools: 0,
      jobs: [],
    },
  });

  assert.equal(agent?.runtime?.idle, false);
  assert.equal(agent?.runtime?.busy, false);
  assert.equal(agent?.runtime?.waitingForInput, true);
  assert.equal(agent?.running, false);
});
