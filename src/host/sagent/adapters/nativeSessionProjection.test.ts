import test from "node:test";
import assert from "node:assert/strict";

import { projectNativeSession } from "./nativeSessionProjection";
import {
  toolsFromTurnItems,
  type ConversationTurnItem,
} from "../../../shared/features/conversation/conversationTypes";
import type { SagentNativeRecord } from "../../../shared/protocols/sagentProtocol";

test("hydrates ordered turns, effective models, and typed file changes from native records", () => {
  const projection = projectNativeSession([
    record("UserMessage", "user-message", { content: "work", timestamp: "u1" }),
    record("TurnContext", "metadata", {
      provider: "anthropic",
      model: "opus+fullcontext",
      model_id: "opus",
    }),
    record("Thinking", "thinking", { content: "considering" }),
    record("AssistantMessage", "assistant-message", { content: "before" }),
    record("ToolCall", "tool-call", {
      call_id: "call-1",
      name: "Edit",
      arguments: { file_path: "a.ts" },
    }, { summary: "Edit a.ts", callId: "call-1" }),
    record("FileEditResult", "tool-result", {
      call_id: "call-1",
      path: "/workspace/a.ts",
      is_error: false,
      edits: [{ before: "old", after: "new", start: 1, count: 1 }],
    }, { text: "updated", callId: "call-1" }),
    record("AssistantMessage", "assistant-message", { content: "after" }),
    record("UserMessage", "user-message", { content: "next" }),
    record("TurnContext", "metadata", {
      provider: "anthropic",
      model: "sonnet+fullcontext",
      model_id: "sonnet",
    }),
    record("AssistantMessage", "assistant-message", { content: "done" }),
  ], { agentLabel: "Agent", active: false });

  assert.deepEqual(projection.turns.map((turn) => ({
    text: turn.userText,
    provider: turn.modelIdentity?.provider,
    model: turn.modelIdentity?.model,
    state: turn.state,
  })), [
    { text: "work", provider: "anthropic", model: "opus", state: "completed" },
    { text: "next", provider: "anthropic", model: "sonnet", state: "completed" },
  ]);
  assert.deepEqual(
    projection.turns[0]?.items.map(turnItemValue),
    ["considering", "before", "call-1", "after"],
  );
  assert.equal(toolsFromTurnItems(projection.turns[0]!.items)[0]?.text, "updated");
  assert.equal(projection.fileChanges.length, 1);
  assert.equal(projection.fileChanges[0]?.path, "/workspace/a.ts");
});

test("keeps model-only identity for journals written before provider provenance", () => {
  const projection = projectNativeSession([
    record("UserMessage", "user-message", { content: "work" }),
    record("TurnContext", "metadata", { model: "opus" }),
    record("AssistantMessage", "assistant-message", { content: "done" }),
  ], { agentLabel: "Agent", active: false });

  assert.deepEqual(projection.turns[0]?.modelIdentity, { model: "opus" });
});

test("uses daemon-normalized detached identities and preserves a running final turn", () => {
  const projection = projectNativeSession([
    record("UserMessage", "user-message", { content: "work" }),
    record("ToolCall", "tool-call", {
      call_id: "call-1",
      name: "Shell",
      arguments: {},
    }, { summary: "Run work", callId: "call-1" }),
    record("ToolCall", "tool-call", {
      call_id: "call-1:detached",
      name: "BackgroundTask",
      arguments: {},
    }, { summary: "Deliver work", callId: "call-1", arrival: true }),
    record("ShellCommandResult", "tool-result", {
      call_id: "call-1:detached",
      is_error: false,
    }, { text: "done", callId: "call-1", arrival: true }),
  ], { agentLabel: "Agent", active: true });

  assert.equal(projection.turns.length, 1);
  assert.equal(projection.turns[0]?.state, "running");
  const tools = toolsFromTurnItems(projection.turns[0]!.items);
  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.callId, "call-1");
  assert.equal(tools[0]?.text, "done");
});

test("hides successful orphan results but retains failures", () => {
  const projection = projectNativeSession([
    record("ShellCommandResult", "tool-result", {
      call_id: "success",
      is_error: false,
    }, { text: "done", callId: "success" }),
    record("ShellCommandResult", "tool-result", {
      call_id: "failure",
      is_error: true,
    }, { text: "failed", callId: "failure" }),
  ], { agentLabel: "Agent", active: false });

  assert.equal(projection.turns.length, 1);
  const tools = toolsFromTurnItems(projection.turns[0]!.items);
  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.callId, "failure");
  assert.equal(tools[0]?.state, "failed");
});

function record(
  recordType: string,
  category: SagentNativeRecord["category"],
  value: Record<string, unknown>,
  native?: SagentNativeRecord["native"],
): SagentNativeRecord {
  return {
    recordType,
    category,
    value,
    ...(native ? { native } : {}),
  };
}

function turnItemValue(item: ConversationTurnItem): string {
  switch (item.type) {
    case "assistant": return item.text;
    case "thinking": return item.text;
    case "agent-message": return item.message.text;
    case "tool": return item.activity.callId;
  }
}
