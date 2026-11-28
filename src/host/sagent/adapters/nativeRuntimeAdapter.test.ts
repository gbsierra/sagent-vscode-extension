import test from "node:test";
import assert from "node:assert/strict";

import {
  nativeRuntimeActions,
  nativeRuntimeActivityEvent,
} from "./nativeRuntimeAdapter";

test("maps native streaming and completed records without inferring record shapes", () => {
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelResponseThinking",
      agentLabel: "Agent",
      value: { text: "considering", record: 2 },
    }, "response-4"),
    [{
      type: "assistant.thinking",
      text: "considering",
      recordId: "response-4-2",
      agentLabel: "Agent",
    }],
  );

  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelResponsePartial",
      agentLabel: "Agent",
      value: { text: "hello" },
    }),
    [{ type: "assistant.delta", text: "hello", agentLabel: "Agent" }],
  );

  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelResponseComplete",
      agentLabel: "Agent",
      value: {},
      records: [
        {
          recordType: "Thinking",
          category: "thinking",
          value: { content: "considering" },
        },
        {
          recordType: "AssistantMessage",
          category: "assistant-message",
          value: { content: "done", timestamp: "2026-01-01T00:00:00Z" },
        },
        {
          recordType: "ToolCall",
          category: "tool-call",
          value: { call_id: "call-1", name: "Read", arguments: { file_path: "a" } },
          native: { summary: "Read a" },
        },
      ],
    }),
    [
      {
        type: "assistant.thinking.completed",
        text: "considering",
        recordId: "event-ModelResponseComplete-0",
        agentLabel: "Agent",
      },
      {
        type: "assistant.completed",
        text: "done",
        recordId: "event-ModelResponseComplete-1",
        timestamp: "2026-01-01T00:00:00Z",
        agentLabel: "Agent",
      },
      {
        type: "tool.started",
        callId: "call-1",
        name: "Read",
        summary: "Read a",
        arguments: { file_path: "a" },
        agentLabel: "Agent",
      },
    ],
  );
});

test("keeps exact native type tags as a transition fallback", () => {
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelResponseComplete",
      agentLabel: "Agent",
      value: {
        response: {
          records: [{
            "py/object": "sagent.session.types.AssistantMessage",
            content: "tagged",
          }],
        },
      },
    }),
    [{
      type: "assistant.completed",
      text: "tagged",
      recordId: "event-ModelResponseComplete-0",
      agentLabel: "Agent",
    }],
  );
});

test("preserves Sagent response-record identity from stream through completion", () => {
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelResponsePartial",
      agentLabel: "Agent",
      value: { text: "two", record: 2 },
    }, "response-7"),
    [{
      type: "assistant.delta",
      text: "two",
      recordId: "response-7-2",
      agentLabel: "Agent",
    }],
  );

  const completed = nativeRuntimeActions({
    type: "runtime.event",
    eventType: "ModelResponseComplete",
    agentLabel: "Agent",
    value: {},
    records: [
      { recordType: "AssistantMessage", category: "assistant-message", value: { content: "one " } },
      { recordType: "AssistantMessage", category: "assistant-message", value: { content: null } },
      { recordType: "AssistantMessage", category: "assistant-message", value: { content: "two" } },
    ],
  }, "response-7");

  assert.deepEqual(
    completed.map((action) => action.type === "assistant.completed" ? action.recordId : undefined),
    ["response-7-0", "response-7-1", "response-7-2"],
  );
});

test("maps committed user input and native lifecycle boundaries", () => {
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "UserMessage",
      category: "user-message",
      agentLabel: "Agent",
      value: { content: "fix it", timestamp: "now" },
    }),
    [{ type: "turn.started", text: "fix it", timestamp: "now", agentLabel: "Agent" }],
  );
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelCallStarted",
      agentLabel: "Agent",
      value: { provider: "anthropic", model: "claude-sonnet" },
    }),
    [{
      type: "turn.model.selected",
      modelIdentity: { provider: "anthropic", model: "claude-sonnet" },
      agentLabel: "Agent",
    }],
  );
  assert.deepEqual(
    nativeRuntimeActions({ type: "runtime.event", eventType: "AgentIdle", value: {} }),
    [{ type: "turn.completed", agentLabel: undefined }],
  );
  assert.deepEqual(
    nativeRuntimeActions({ type: "runtime.event", eventType: "Halt", value: {} }),
    [{ type: "turn.cancelled", agentLabel: undefined }],
  );
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ModelResponseCancelled",
      value: {},
    }),
    [],
  );
});

test("maps every concrete native tool result through its category", () => {
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "FileEditResult",
      category: "tool-result",
      native: { text: "updated a.ts" },
      value: {
        call_id: "call-1",
        path: "/workspace/a.ts",
        is_error: false,
        edits: [{ before: "old", after: "new", start: 2, count: 1 }],
      },
    }),
    [{
      type: "tool.completed",
      callId: "call-1",
      text: "updated a.ts",
      isError: false,
      state: "completed",
      path: "/workspace/a.ts",
      fileChange: {
        kind: "edit",
        edits: [{ before: "old", after: "new", start: 2, count: 1 }],
      },
      agentLabel: undefined,
    }],
  );
});

test("uses native tool summaries and retains the streamed-wrapper fallback", () => {
  assert.deepEqual(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ToolCallStarted",
      native: { summary: "Edit a.ts" },
      value: { call: { call_id: "call-1", name: "Edit", arguments: {} } },
    })[0],
    {
      type: "tool.started",
      callId: "call-1",
      name: "Edit",
      summary: "Edit a.ts",
      arguments: {},
      agentLabel: undefined,
    },
  );
  assert.equal(
    nativeRuntimeActions({
      type: "runtime.event",
      eventType: "ToolResultStreamed",
      value: { result: { call_id: "call-1", content: "legacy result" } },
    })[0]?.type,
    "tool.completed",
  );
});

test("maps native lifecycle boundaries to runtime activity", () => {
  assert.equal(
    nativeRuntimeActivityEvent({
      type: "runtime.event",
      eventType: "AgentToAgentMessage",
      category: "agent-message",
      value: { sender: "child", recipient: "Agent", content: "done" },
    }),
    undefined,
  );
  assert.deepEqual(
    nativeRuntimeActivityEvent({
      type: "runtime.event",
      eventType: "ModelCallSuspended",
      agentLabel: "Agent",
      value: { exception: { message: "rate limited" }, attempt: 2, until: 123 },
    }),
    {
      type: "retry.waiting",
      attempt: 2,
      until: 123,
      message: "rate limited",
      agentLabel: "Agent",
    },
  );
  assert.deepEqual(
    nativeRuntimeActivityEvent({
      type: "runtime.event",
      eventType: "AgentIdle",
      value: {},
    }),
    { type: "turn.completed", agentLabel: undefined },
  );
  assert.deepEqual(
    nativeRuntimeActivityEvent({ type: "runtime.event", eventType: "Halt", value: {} }),
    { type: "turn.cancelled", agentLabel: undefined },
  );
  assert.equal(
    nativeRuntimeActivityEvent({ type: "runtime.event", eventType: "FutureEvent", value: {} }),
    undefined,
  );
});

test("uses the same native tool projection for runtime activity", () => {
  assert.deepEqual(
    nativeRuntimeActivityEvent({
      type: "runtime.event",
      eventType: "ShellCommandResult",
      category: "tool-result",
      native: { text: "done" },
      agentLabel: "Agent",
      value: { call_id: "call-2", is_error: false },
    }),
    {
      type: "tool.completed",
      callId: "call-2",
      status: "completed",
      text: "done",
      isError: false,
      agentLabel: "Agent",
    },
  );
});
