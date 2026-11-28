import { strict as assert } from "node:assert";
import test from "node:test";

import {
  assistantTextFromTurnItems,
  createInitialConversationState,
  toolsFromTurnItems,
  type CommandOutputRecord,
  type ConversationTurnItem,
} from "../../shared/features/conversation/conversationTypes";
import {
  applyRuntimeActivityEvent,
  applyRuntimeSnapshot,
  createInitialRuntimeActivityState,
} from "../../shared/features/runtimeActivity/runtimeActivityModel";
import { reduceConversation } from "./conversationStore";

function commandOutput(id: string, text: string): CommandOutputRecord {
  return {
    id,
    agentLabel: "Agent",
    text,
    tone: "note",
    command: "/tasks",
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

test("keeps command output and normal turns in dispatch order", () => {
  let state = createInitialConversationState();

  state = reduceConversation(state, {
    type: "command.output",
    output: commandOutput("command-1", "first command"),
  });
  state = reduceConversation(state, {
    type: "turn.started",
    text: "normal message",
  });
  state = reduceConversation(state, {
    type: "command.output",
    output: commandOutput("command-2", "second command"),
  });

  assert.deepEqual(
    state.timeline.map((item) => item.id),
    ["command-1", state.turns[0]!.id, "command-2"],
  );
});

test("creates a visible turn only from Sagent's committed user message", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, {
    type: "turn.started",
    text: "normal message",
    turnId: "native-turn-1",
  });

  assert.equal(state.turns[0]!.id, "native-turn-1");
  assert.deepEqual(state.timeline, [{ type: "turn", id: "native-turn-1" }]);
  assert.equal(state.turns[0]!.state, "running");
});

test("applies Sagent's selected model to the active native turn", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, {
    type: "turn.started",
    text: "normal message",
  });
  state = reduceConversation(state, {
    type: "turn.model.selected",
    modelIdentity: { provider: "anthropic", model: "claude-sonnet" },
  });

  assert.deepEqual(state.turns[0]?.modelIdentity, {
    provider: "anthropic",
    model: "claude-sonnet",
  });
});

test("keeps submissions separate until the matching native message commits", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, {
    type: "submission.started",
    id: "submission-1",
    text: "queued work",
    agentLabel: "Agent",
    mode: "queued",
  });

  assert.equal(state.turns.length, 0);
  assert.equal(state.uncommittedSubmissions.length, 1);

  state = reduceConversation(state, {
    type: "turn.started",
    text: "queued work",
    agentLabel: "Agent",
  });

  assert.equal(state.uncommittedSubmissions.length, 0);
  assert.equal(state.turns.length, 1);
  assert.equal(state.turns[0]?.userText, "queued work");
});

test("session hydration reconnects live events to a running native turn", () => {
  const turn = {
    id: "turn-1",
    userText: "work",
    items: [{ type: "assistant" as const, id: "assistant-0", text: "partial" }],
    state: "running" as const,
  };
  let state = reduceConversation(createInitialConversationState(), {
    type: "session.opened",
    turns: [turn],
    agentLabel: "Agent",
  });
  state = reduceConversation(state, {
    type: "runtime.activity.updated",
    state: applyRuntimeSnapshot(createInitialRuntimeActivityState(), {
      idle: false,
      busy: true,
      waitingForInput: false,
      acceptsUserDispatch: false,
      acceptsDeferredDispatch: false,
      modelCall: true,
      compacting: false,
      cohortSize: 0,
      runningTools: 0,
      jobs: [],
    }),
  });
  state = reduceConversation(state, { type: "assistant.delta", text: " response" });

  assert.equal(state.activeTurnId, "turn-1");
  assert.equal(state.connection, "working");
  assert.equal(assistantTextFromTurnItems(state.turns[0]!.items), "partial response");
});

test("reconnect hydration restores the journal after a daemon disconnect", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, {
    type: "connection.error",
    message: "Sagent server exited",
  });
  assert.equal(state.connection, "error");

  state = reduceConversation(state, {
    type: "session.opened",
    path: "/workspace/.sagent/session.jsonl",
    turns: [{
      id: "turn-1",
      userText: "recover this session",
      items: [{ type: "assistant", id: "assistant-0", text: "recovered" }],
      state: "completed",
    }],
    agentLabel: "Agent",
  });
  state = reduceConversation(state, {
    type: "runtime.activity.updated",
    state: applyRuntimeSnapshot(createInitialRuntimeActivityState(), {
      idle: true,
      busy: false,
      waitingForInput: false,
      acceptsUserDispatch: true,
      acceptsDeferredDispatch: true,
      modelCall: false,
      compacting: false,
      cohortSize: 0,
      runningTools: 0,
      jobs: [],
    }),
  });

  assert.equal(state.connection, "ready");
  assert.equal(state.turns[0]?.userText, "recover this session");
  assert.equal(assistantTextFromTurnItems(state.turns[0]!.items), "recovered");
});

test("journal turn records never change Sagent runtime status", () => {
  let state = reduceConversation(createInitialConversationState(), {
    type: "runtime.activity.updated",
    state: applyRuntimeSnapshot(createInitialRuntimeActivityState(), {
      idle: true,
      busy: false,
      waitingForInput: false,
      acceptsUserDispatch: true,
      acceptsDeferredDispatch: true,
      modelCall: false,
      compacting: false,
      cohortSize: 0,
      runningTools: 0,
      jobs: [],
    }),
  });
  state = reduceConversation(state, {
    type: "turn.started",
    text: "peer message",
    agentLabel: "Agent",
  });

  assert.equal(state.connection, "ready");
  assert.equal(state.runtimeActivity.phase, "idle");
  assert.equal(state.turns[0]?.state, "running");
});

test("a rejected submission does not fail an already running native turn", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, { type: "turn.started", text: "running" });
  state = reduceConversation(state, {
    type: "submission.started",
    id: "submission-2",
    text: "steer",
    agentLabel: "Agent",
    mode: "immediate",
  });
  state = reduceConversation(state, {
    type: "submission.failed",
    id: "submission-2",
    message: "not accepted",
  });

  assert.equal(state.turns[0]?.state, "running");
  assert.equal(state.activeTurnId, state.turns[0]?.id);
  assert.equal(state.uncommittedSubmissions.length, 1);
  assert.equal(state.uncommittedSubmissions[0]?.status, "failed");
  assert.equal(state.uncommittedSubmissions[0]?.error, "not accepted");
  assert.equal(state.lastError, "not accepted");
});

test("removes command output from the presentation timeline only", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, {
    type: "command.output",
    output: commandOutput("command-1", "remove me"),
  });
  state = reduceConversation(state, {
    type: "turn.started",
    text: "keep me",
  });

  state = reduceConversation(state, {
    type: "command.output.removed",
    id: "command-1",
  });

  assert.deepEqual(state.commandOutputs, []);
  assert.deepEqual(state.timeline, [{ type: "turn", id: state.turns[0]!.id }]);
  assert.equal(state.turns[0]!.userText, "keep me");
});

test("keeps live assistant and tool activity in native event order", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, { type: "turn.started", text: "work" });
  state = reduceConversation(state, { type: "assistant.delta", text: "before" });
  state = reduceConversation(state, {
    type: "tool.started",
    callId: "a",
    name: "Read",
    summary: "Read a",
  });
  state = reduceConversation(state, {
    type: "tool.started",
    callId: "b",
    name: "Read",
    summary: "Read b",
  });
  state = reduceConversation(state, { type: "assistant.delta", text: "after" });
  state = reduceConversation(state, {
    type: "tool.started",
    callId: "c",
    name: "Write",
    summary: "Write c",
  });
  state = reduceConversation(state, {
    type: "tool.completed",
    callId: "b",
    text: "b result",
    isError: false,
    state: "completed",
  });
  state = reduceConversation(state, {
    type: "tool.completed",
    callId: "a",
    text: "a result",
    isError: false,
    state: "completed",
  });

  const turn = state.turns[0]!;
  assert.deepEqual(
    turn.items.map(turnItemValue),
    ["before", "a", "b", "after", "c"],
  );
  const tools = toolsFromTurnItems(turn.items);
  assert.deepEqual(tools.map((tool) => tool.callId), ["a", "b", "c"]);
  assert.equal(tools[0]!.text, "a result");
  assert.equal(tools[1]!.text, "b result");
});

test("a committed mid-turn user message completes the prior visual turn", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, {
    type: "turn.started",
    text: "first message",
    turnId: "turn-1",
  });
  assert.equal(state.turns[0]!.state, "running");
  assert.equal(state.activeTurnId, "turn-1");

  state = reduceConversation(state, { type: "turn.started", text: "mid-turn steer" });
  assert.equal(state.turns.length, 2);
  assert.equal(state.turns[0]!.state, "completed");
  assert.equal(state.turns[1]!.state, "running");
  assert.equal(state.activeTurnId, state.turns[1]!.id);
});

test("AgentIdle completes the active turn without replacing native response text", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, { type: "turn.started", text: "work" });
  state = reduceConversation(state, { type: "assistant.delta", text: "partial" });
  state = reduceConversation(state, { type: "assistant.completed", text: "final answer" });
  state = reduceConversation(state, { type: "turn.completed" });
  state = reduceConversation(state, {
    type: "runtime.activity.updated",
    state: applyRuntimeActivityEvent(state.runtimeActivity, { type: "turn.completed" }),
  });

  assert.equal(assistantTextFromTurnItems(state.turns[0]!.items), "final answer");
  assert.equal(state.turns[0]!.items[0]?.type, "assistant");
  assert.equal(state.turns[0]!.state, "completed");
  assert.equal(state.activeTurnId, undefined);
  assert.equal(state.connection, "ready");
});

test("completed response records replace streamed thinking and preserve multiple rounds", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, { type: "turn.started", text: "work" });
  state = reduceConversation(state, { type: "assistant.thinking", text: "partial thought" });
  state = reduceConversation(state, {
    type: "assistant.thinking.completed",
    text: "complete thought",
  });
  state = reduceConversation(state, { type: "assistant.thinking", text: "next partial" });
  state = reduceConversation(state, {
    type: "assistant.thinking.completed",
    text: "next complete thought",
  });
  state = reduceConversation(state, { type: "assistant.delta", text: "first partial" });
  state = reduceConversation(state, { type: "assistant.completed", text: "first" });
  state = reduceConversation(state, {
    type: "tool.started",
    callId: "call-1",
    name: "Read",
    summary: "Read a",
  });
  state = reduceConversation(state, { type: "assistant.delta", text: "second partial" });
  state = reduceConversation(state, { type: "assistant.completed", text: "second" });

  assert.deepEqual(
    state.turns[0]!.items
      .filter((item) => item.type === "thinking")
      .map((item) => item.text),
    ["complete thought", "next complete thought"],
  );
  assert.equal(assistantTextFromTurnItems(state.turns[0]!.items), "firstsecond");
  assert.deepEqual(
    state.turns[0]!.items.map(turnItemValue),
    ["complete thought", "next complete thought", "first", "call-1", "second"],
  );
});

test("preserves reasoning, tools, agent communication, and output in native order", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, { type: "turn.started", text: "work" });
  state = reduceConversation(state, {
    type: "assistant.thinking",
    text: "partial",
    recordId: "response-1-0",
  });
  state = reduceConversation(state, {
    type: "tool.started",
    callId: "call-1",
    name: "Read",
    summary: "Read a",
  });
  state = reduceConversation(state, {
    type: "assistant.thinking.completed",
    text: "complete reasoning",
    recordId: "response-1-0",
  });
  state = reduceConversation(state, {
    type: "message.created",
    id: "message-1",
    kind: "agent",
    sender: "reviewer",
    recipient: "Agent",
    text: "reviewed",
  });
  state = reduceConversation(state, {
    type: "assistant.completed",
    text: "final",
    recordId: "response-2-0",
  });

  assert.deepEqual(
    state.turns[0]!.items.map(turnItemValue),
    ["complete reasoning", "call-1", "reviewed", "final"],
  );
});

test("completed native records reconcile by response record without erasing streamed output", () => {
  let state = createInitialConversationState();
  state = reduceConversation(state, { type: "turn.started", text: "work" });
  state = reduceConversation(state, {
    type: "assistant.delta",
    text: "one ",
    recordId: "response-7-0",
  });
  state = reduceConversation(state, {
    type: "tool.started",
    callId: "call-1",
    name: "Read",
    summary: "Read a",
  });
  state = reduceConversation(state, {
    type: "assistant.delta",
    text: "two",
    recordId: "response-7-2",
  });

  state = reduceConversation(state, {
    type: "assistant.completed",
    text: "one ",
    recordId: "response-7-0",
  });
  state = reduceConversation(state, {
    type: "assistant.completed",
    text: "",
    recordId: "response-7-1",
  });
  state = reduceConversation(state, {
    type: "assistant.completed",
    text: "two",
    recordId: "response-7-2",
  });

  const turn = state.turns[0]!;
  assert.equal(assistantTextFromTurnItems(turn.items), "one two");
  assert.deepEqual(
    turn.items.map(turnItemValue),
    ["one ", "call-1", "two"],
  );
});

test("Halt and model errors close the visual turn they terminate", () => {
  let cancelled = createInitialConversationState();
  cancelled = reduceConversation(cancelled, { type: "turn.started", text: "stop" });
  cancelled = reduceConversation(cancelled, { type: "turn.cancelled" });
  assert.equal(cancelled.turns[0]!.state, "cancelled");
  assert.equal(cancelled.activeTurnId, undefined);

  let failed = createInitialConversationState();
  failed = reduceConversation(failed, { type: "turn.started", text: "fail" });
  failed = reduceConversation(failed, { type: "turn.failed", message: "provider failed" });
  assert.equal(failed.turns[0]!.state, "failed");
  assert.equal(failed.turns[0]!.error, "provider failed");
  assert.equal(failed.activeTurnId, undefined);
});
