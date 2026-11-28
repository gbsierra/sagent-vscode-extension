import {
  createInitialConversationState,
  toolsFromTurnItems,
  type AgentActivity,
  type AgentActivityRecord,
  type AgentMessage,
  type CommandOutputRecord,
  type ConversationModelIdentity,
  type ConversationState,
  type ConversationTurnItem,
  type ConversationTimelineItem,
  type ConversationTurn,
  type ToolActivity,
  type TurnState,
} from "../../shared/features/conversation/conversationTypes";
import type {
  SagentFileChange,
  SagentSessionList,
  SagentTeamState,
} from "../../shared/protocols/sagentProtocol";
import type { SagentCommandDescriptor } from "../../shared/protocols/sagentProtocol";
import type {
  SagentRekursivContext,
  SagentRekursivSkillCandidate,
} from "../../shared/protocols/sagentProtocol";
import type { ModelSettingsSnapshot } from "../../shared/features/modelSettings/modelSettingsContract";
import type { RuntimeActivityState } from "../../shared/features/runtimeActivity/runtimeActivityModel";
import {
  sessionNavigationCreationState,
  sessionNavigationErrorState,
  sessionNavigationLoadingState,
  sessionNavigationSelectionState,
  sessionNavigationStateFromList,
} from "../../shared/features/sessionNavigation";
import {
  createChangeReviewModel,
  type ChangeReviewPresentationTarget,
} from "../../shared/features/changeReview/changeReviewModel";

export type {
  ConnectionState,
  ConversationState,
  ConversationTurn,
  AgentActivity,
  AgentMessage,
  ConversationTurnItem,
  ToolActivity,
  ToolActivityState,
  TurnState,
} from "../../shared/features/conversation/conversationTypes";

export type ConversationAction =
  | { type: "connection.started" }
  | {
      type: "session.opened";
      path?: string;
      turns: ConversationTurn[];
      agentLabel?: string;
    }
  | { type: "sessions.loading" }
  | { type: "sessions.updated"; listing: SagentSessionList }
  | { type: "sessions.failed"; message: string }
  | { type: "session.selection.started"; sessionPath: string }
  | { type: "session.creation.started" }
  | { type: "agent.session.opened"; label: string; path?: string; turns: ConversationTurn[] }
  | { type: "team.updated"; team: SagentTeamState }
  | { type: "model.settings.updated"; snapshot: ModelSettingsSnapshot }
  | { type: "rekursiv.context.updated"; context: SagentRekursivContext }
  | { type: "rekursiv.candidates.updated"; candidates: SagentRekursivSkillCandidate[] }
  | { type: "commands.updated"; descriptors: SagentCommandDescriptor[] }
  | { type: "command.output"; output: CommandOutputRecord }
  | { type: "command.output.removed"; id: string }
  | { type: "runtime.activity.updated"; state: RuntimeActivityState }
  | { type: "changes.updated"; targets: readonly ChangeReviewPresentationTarget[] }
  | {
      type: "submission.started";
      id: string;
      text: string;
      agentLabel: string;
      mode: "immediate" | "queued" | "deferred";
    }
  | { type: "submission.failed"; id: string; message: string }
  | {
      type: "turn.started";
      text: string;
      turnId?: string;
      agentLabel?: string;
      modelIdentity?: ConversationModelIdentity;
      timestamp?: string;
    }
  | {
      type: "turn.model.selected";
      modelIdentity: ConversationModelIdentity;
      agentLabel?: string;
    }
  | { type: "turn.cancelling" }
  | { type: "assistant.delta"; text: string; recordId?: string; agentLabel?: string }
  | { type: "assistant.completed"; text: string; recordId?: string; agentLabel?: string; timestamp?: string }
  | { type: "assistant.thinking"; text: string; recordId?: string; agentLabel?: string }
  | { type: "assistant.thinking.completed"; text: string; recordId?: string; agentLabel?: string }
  | {
      type: "message.created";
      id: string;
      kind: "user" | "agent";
      text: string;
      turnId?: string;
      sender?: string;
      recipient?: string;
      agentLabel?: string;
      timestamp?: string;
    }
  | {
      type: "tool.started";
      callId: string;
      name: string;
      summary: string;
      arguments?: Record<string, unknown>;
      agentLabel?: string;
    }
  | {
      type: "tool.completed";
      callId: string;
      text: string;
      isError: boolean;
      state: ToolActivity["state"];
      path?: string;
      fileChange?: SagentFileChange;
      agentLabel?: string;
    }
  | { type: "status.changed"; text: string; agentLabel?: string }
  | {
      type: "agent.event";
      label: string;
      event: string;
      text?: string;
      records?: AgentActivityRecord[];
    }
  | {
      type: "agent.completed";
      label: string;
      elapsed?: number;
      tokens?: number;
      cost?: number;
    }
  | { type: "turn.completed"; text?: string; agentLabel?: string }
  | { type: "turn.cancelled"; agentLabel?: string }
  | { type: "turn.failed"; message: string; agentLabel?: string }
  | { type: "connection.error"; message: string }
  | { type: "connection.disconnected" }
  | { type: "request.failed"; message: string };

let nextTurnNumber = 1;

export function reduceConversation(
  state: ConversationState,
  action: ConversationAction,
): ConversationState {
  switch (action.type) {
    case "connection.started":
      return { ...state, connection: "starting", statusText: "Starting Sagent…", lastError: undefined };
    case "session.opened": {
      const turns = action.turns;
      const activeTurnId = lastRunningTurnId(turns);
      return {
        ...state,
        sessionPath: action.path,
        sessionNavigation: action.path
          ? {
              ...state.sessionNavigation,
              activePath: action.path,
              pendingAction: undefined,
            }
          : state.sessionNavigation,
        lastError: undefined,
        agents: [],
        commandDescriptors: [],
        commandOutputs: [],
        uncommittedSubmissions: [],
        selectedAgentLabel: action.agentLabel ?? state.selectedAgentLabel,
        turns,
        timeline: timelineFromTurns(turns),
        activeTurnId,
      };
    }
    case "sessions.loading":
      return {
        ...state,
        sessionNavigation: sessionNavigationLoadingState(state.sessionNavigation),
      };
    case "sessions.updated":
      return {
        ...state,
        sessionNavigation: sessionNavigationStateFromList(action.listing),
      };
    case "sessions.failed":
      return {
        ...state,
        sessionNavigation: sessionNavigationErrorState(
          state.sessionNavigation,
          action.message,
        ),
      };
    case "session.selection.started":
      return {
        ...state,
        sessionNavigation: sessionNavigationSelectionState(
          state.sessionNavigation,
          action.sessionPath,
        ),
      };
    case "session.creation.started":
      return {
        ...state,
        sessionNavigation: sessionNavigationCreationState(state.sessionNavigation),
      };
    case "agent.session.opened": {
      const turns = action.turns;
      const activeTurnId = lastRunningTurnId(turns);
      return {
        ...state,
        sessionPath: action.path,
        sessionNavigation: action.path
          ? {
              ...state.sessionNavigation,
              activePath: action.path,
              pendingAction: undefined,
            }
          : state.sessionNavigation,
        lastError: undefined,
        selectedAgentLabel: action.label,
        commandOutputs: [],
        turns,
        timeline: timelineFromTurns(turns),
        activeTurnId,
      };
    }
    case "team.updated":
      return {
        ...state,
        teamOpen: action.team.open,
        teamAgents: action.team.agents,
        selectedAgentLabel: selectedAgentForTeam(state.selectedAgentLabel, action.team.agents),
      };
    case "model.settings.updated":
      return { ...state, modelSettings: action.snapshot };
    case "rekursiv.context.updated":
      return { ...state, rekursivContext: action.context };
    case "rekursiv.candidates.updated":
      return { ...state, rekursivCandidates: action.candidates };
    case "commands.updated":
      return { ...state, commandDescriptors: action.descriptors };
    case "command.output": {
      const commandOutputs = [...state.commandOutputs.slice(-49), action.output];
      return {
        ...state,
        commandOutputs,
        timeline: pruneTimeline(
          [...state.timeline, { type: "command", id: action.output.id }],
          commandOutputs,
        ),
      };
    }
    case "command.output.removed":
      return {
        ...state,
        commandOutputs: state.commandOutputs.filter((output) => output.id !== action.id),
        timeline: state.timeline.filter(
          (item) => item.type !== "command" || item.id !== action.id,
        ),
      };
    case "runtime.activity.updated":
      return {
        ...state,
        connection: action.state.phase === "idle" ? "ready" : "working",
        statusText: action.state.statusText ?? state.statusText,
        runtimeActivity: action.state,
      };
    case "changes.updated":
      return {
        ...state,
        changeReview: createChangeReviewModel(action.targets),
      };
    case "submission.started":
      return {
        ...state,
        uncommittedSubmissions: [...state.uncommittedSubmissions, {
          id: action.id,
          text: action.text,
          agentLabel: action.agentLabel,
          mode: action.mode,
          status: "sending",
        }],
      };
    case "submission.failed":
      return {
        ...state,
        uncommittedSubmissions: state.uncommittedSubmissions.map((submission) =>
          submission.id === action.id
            ? { ...submission, status: "failed" as const, error: action.message }
            : submission),
        lastError: action.message,
      };
    case "turn.started": {
      const committedState = consumeUncommittedSubmission(state, action.text, action.agentLabel);
      if (!eventBelongsToSelectedAgent(committedState, action.agentLabel)) {
        return committedState;
      }
      const turn = createTurn(action.text, "running", action.turnId, action.modelIdentity);
      if (action.timestamp) {
        turn.userTimestamp = action.timestamp;
      }
      const turns = committedState.turns.map((existing) =>
        existing.state === "running"
          ? {
              ...existing,
              state: "completed" as const,
              elapsedSeconds: elapsedSeconds(existing.startedAtMs),
            }
          : existing,
      );
      return {
        ...committedState,
        activeTurnId: turn.id,
        turns: [...turns, turn],
        timeline: [...committedState.timeline, { type: "turn", id: turn.id }],
      };
    }
    case "turn.model.selected":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return updateActiveTurn(state, (turn) => ({
        ...turn,
        modelIdentity: action.modelIdentity,
      }));
    case "turn.cancelling":
      return { ...state, connection: "cancelling", statusText: "Stopping…" };
    case "assistant.delta":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return updateActiveTurn(state, (turn) => ({
        ...turn,
        state: "running",
        items: appendAssistantText(turn.items, action.text, action.recordId),
      }));
    case "assistant.completed":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return updateActiveTurn(state, (turn) => {
        const items = completeAssistantText(turn.items, action.text, action.recordId);
        return {
          ...turn,
          state: "running",
          ...(action.timestamp ? { assistantTimestamp: action.timestamp } : {}),
          items,
        };
      });
    case "assistant.thinking":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return updateActiveTurn(state, (turn) => ({
        ...turn,
        items: appendThinkingText(turn.items, action.text, action.recordId),
      }));
    case "assistant.thinking.completed":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return updateActiveTurn(state, (turn) => ({
        ...turn,
        items: completeThinkingText(turn.items, action.text, action.recordId),
      }));
    case "message.created":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      if (action.kind === "user") {
        return updateUserTimestamp(state, action);
      }
      return appendAgentMessage(state, action);
    case "tool.started":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return updateActiveTurn(state, (turn) => ({
        ...turn,
        items: appendTool(turn.items, {
          callId: action.callId,
          name: action.name,
          summary: action.summary,
          state: "running",
          text: "",
          ...(action.arguments ? { arguments: action.arguments } : {}),
        }),
      }));
    case "tool.completed": {
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      const target = findTurnWithTool(state, action.callId)
        ?? (action.isError ? activeTurn(state) : undefined);
      if (!target) {
        return state;
      }
      return updateTurn(state, target.id, (turn) => {
        const existing = toolsFromTurnItems(turn.items).find(
          (tool) => tool.callId === action.callId,
        );
        const tool: ToolActivity = {
          callId: action.callId,
          name: existing?.name ?? "Tool",
          summary: existing?.summary ?? "Completed tool activity",
          state: action.state,
          text: action.text,
          ...(existing?.arguments ? { arguments: existing.arguments } : {}),
          ...(action.path ? { path: action.path } : {}),
        };
        return {
          ...turn,
          items: updateToolItem(turn.items, tool),
        };
      });
    }
    case "status.changed":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return { ...state, statusText: action.text };
    case "agent.event":
      return {
        ...state,
        statusText: `${action.label}: ${action.event}`,
        agents: upsertAgent(state.agents, {
          label: action.label,
          state: "working",
          lastEvent: action.event,
          ...(action.text ? { text: action.text } : {}),
          ...(action.records ? { records: action.records } : {}),
        }),
      };
    case "agent.completed":
      return {
        ...state,
        agents: upsertAgent(state.agents, {
          label: action.label,
          state: "completed",
          lastEvent: "completed",
          ...(action.elapsed !== undefined ? { elapsed: action.elapsed } : {}),
          ...(action.tokens !== undefined ? { tokens: action.tokens } : {}),
          ...(action.cost !== undefined ? { cost: action.cost } : {}),
        }),
      };
    case "turn.completed":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return finishActiveTurn(updateActiveTurn(
        state,
        (turn) => ({
          ...turn,
          state: "completed",
          elapsedSeconds: elapsedSeconds(turn.startedAtMs),
          // Legacy completion notifications may carry final text. Native
          // AgentIdle carries no text and preserves the completed records.
          items: action.text === undefined
            ? turn.items
            : completeAssistantText(turn.items, action.text),
        }),
      ));
    case "turn.cancelled":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return finishActiveTurn(updateActiveTurn(
        state,
        (turn) => ({
          ...turn,
          state: "cancelled",
          elapsedSeconds: elapsedSeconds(turn.startedAtMs),
        }),
      ));
    case "turn.failed":
      if (!eventBelongsToSelectedAgent(state, action.agentLabel)) {
        return state;
      }
      return finishActiveTurn(updateActiveTurn(
        {
          ...state,
          lastError: action.message,
        },
        (turn) => ({
          ...turn,
          state: "failed",
          elapsedSeconds: elapsedSeconds(turn.startedAtMs),
          error: action.message,
        }),
      ));
    case "request.failed":
      return {
        ...state,
        lastError: action.message,
        ...(state.activeTurnId
          ? {}
          : { connection: "ready" as const, statusText: "Ready" }),
      };
    case "connection.error":
      return {
        ...state,
        connection: "error",
        statusText: "Connection error",
        lastError: action.message,
      };
    case "connection.disconnected":
      return { ...state, connection: "disconnected", statusText: "Disconnected" };
  }
}

function timelineFromTurns(turns: readonly ConversationTurn[]): ConversationTimelineItem[] {
  return turns.map((turn) => ({ type: "turn", id: turn.id }));
}

function lastRunningTurnId(turns: readonly ConversationTurn[]): string | undefined {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    if (turns[index]?.state === "running") {
      return turns[index]?.id;
    }
  }
  return undefined;
}

function consumeUncommittedSubmission(
  state: ConversationState,
  text: string,
  agentLabel: string | undefined,
): ConversationState {
  const index = state.uncommittedSubmissions.findIndex((submission) =>
    submission.status === "sending"
    && submission.text === text
    && (agentLabel === undefined || submission.agentLabel === agentLabel),
  );
  const fallbackIndex = index >= 0
    ? index
    : state.uncommittedSubmissions.findIndex((submission) =>
        submission.text === text
        && (agentLabel === undefined || submission.agentLabel === agentLabel),
      );
  if (fallbackIndex < 0) {
    return state;
  }
  return {
    ...state,
    uncommittedSubmissions: [
      ...state.uncommittedSubmissions.slice(0, fallbackIndex),
      ...state.uncommittedSubmissions.slice(fallbackIndex + 1),
    ],
  };
}

function pruneTimeline(
  timeline: readonly ConversationTimelineItem[],
  commandOutputs: readonly CommandOutputRecord[],
): ConversationTimelineItem[] {
  const commandIds = new Set(commandOutputs.map((output) => output.id));
  return timeline.filter(
    (item) => item.type === "turn" || commandIds.has(item.id),
  );
}

export class ConversationStore {
  private state: ConversationState;
  private readonly listeners = new Set<(state: ConversationState) => void>();

  public constructor(initialState = createInitialConversationState()) {
    this.state = initialState;
  }

  public getState(): ConversationState {
    return this.state;
  }

  public dispatch(action: ConversationAction): void {
    this.state = reduceConversation(this.state, action);
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public subscribe(listener: (state: ConversationState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

function createTurn(
  userText: string,
  state: TurnState,
  id?: string,
  modelIdentity?: ConversationModelIdentity,
): ConversationTurn {
  return {
    id: id ?? `turn-${nextTurnNumber++}`,
    userText,
    items: [],
    state,
    ...(state === "running" ? { startedAtMs: Date.now() } : {}),
    ...(modelIdentity ? { modelIdentity } : {}),
  };
}

function elapsedSeconds(startedAtMs: number | undefined): number | undefined {
  return startedAtMs === undefined
    ? undefined
    : Math.max(0, (Date.now() - startedAtMs) / 1_000);
}

function appendAssistantText(
  items: ConversationTurnItem[],
  text: string,
  recordId?: string,
): ConversationTurnItem[] {
  if (recordId) {
    const index = items.findIndex(
      (item) => item.type === "assistant" && item.id === recordId,
    );
    if (index >= 0) {
      const item = items[index];
      if (item?.type === "assistant") {
        return [
          ...items.slice(0, index),
          { ...item, text: item.text + text },
          ...items.slice(index + 1),
        ];
      }
    }
    return appendAssistantItem(items, recordId, text);
  }
  const last = items[items.length - 1];
  if (last?.type === "assistant") {
    return [...items.slice(0, -1), { ...last, text: last.text + text }];
  }
  return appendAssistantItem(items, `assistant-${items.length}`, text);
}

function appendAssistantItem(
  items: ConversationTurnItem[],
  id: string,
  text: string,
): ConversationTurnItem[] {
  return [...items, { type: "assistant", id, text }];
}

function completeAssistantText(
  items: ConversationTurnItem[],
  text: string,
  recordId?: string,
): ConversationTurnItem[] {
  // Sagent permits empty AssistantMessage records and its native TUI does not
  // render them. They must not erase text already delivered for another record.
  if (!text.trim()) {
    return items;
  }
  if (recordId) {
    const index = items.findIndex(
      (item) => item.type === "assistant" && item.id === recordId,
    );
    if (index >= 0) {
      const item = items[index];
      if (item?.type === "assistant") {
        return [
          ...items.slice(0, index),
          { ...item, text },
          ...items.slice(index + 1),
        ];
      }
    }
    return appendAssistantItem(items, recordId, text);
  }
  const last = items[items.length - 1];
  if (last?.type === "assistant") {
    return [...items.slice(0, -1), { ...last, text }];
  }
  return appendAssistantItem(items, `assistant-${items.length}`, text);
}

function appendThinkingText(
  items: ConversationTurnItem[],
  text: string,
  recordId?: string,
): ConversationTurnItem[] {
  const index = recordId
    ? items.findIndex((item) => item.type === "thinking" && item.id === recordId)
    : lastStreamingThinkingIndex(items);
  if (index >= 0) {
    const item = items[index];
    if (item?.type === "thinking") {
      return [
        ...items.slice(0, index),
        { ...item, text: item.text + text, streaming: true },
        ...items.slice(index + 1),
      ];
    }
  }
  return [...items, {
    type: "thinking",
    id: recordId ?? `thinking-${items.length}`,
    text,
    streaming: true,
  }];
}

function completeThinkingText(
  items: ConversationTurnItem[],
  text: string,
  recordId?: string,
): ConversationTurnItem[] {
  const index = recordId
    ? items.findIndex((item) => item.type === "thinking" && item.id === recordId)
    : lastStreamingThinkingIndex(items);
  if (index >= 0) {
    const item = items[index];
    if (item?.type === "thinking") {
      return [
        ...items.slice(0, index),
        { ...item, text, streaming: false },
        ...items.slice(index + 1),
      ];
    }
  }
  return text.trim()
    ? [...items, {
        type: "thinking",
        id: recordId ?? `thinking-${items.length}`,
        text,
        streaming: false,
      }]
    : items;
}

function lastStreamingThinkingIndex(items: readonly ConversationTurnItem[]): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.type === "thinking" && item.streaming) {
      return index;
    }
  }
  return -1;
}

function appendTool(items: ConversationTurnItem[], activity: ToolActivity): ConversationTurnItem[] {
  const index = items.findIndex(
    (item) => item.type === "tool" && item.activity.callId === activity.callId,
  );
  if (index < 0) {
    return [...items, { type: "tool", activity }];
  }
  return updateToolItem(items, activity);
}

function updateToolItem(
  items: ConversationTurnItem[],
  activity: ToolActivity,
): ConversationTurnItem[] {
  const index = items.findIndex(
    (item) => item.type === "tool" && item.activity.callId === activity.callId,
  );
  if (index < 0) {
    return [...items, { type: "tool", activity }];
  }
  return items.map((item, itemIndex) =>
    itemIndex === index && item.type === "tool"
      ? { ...item, activity }
      : item,
  );
}

function appendAgentMessage(
  state: ConversationState,
  action: Extract<ConversationAction, { type: "message.created" }>,
): ConversationState {
  const targetId = action.turnId ?? state.activeTurnId;
  if (targetId && state.turns.some((turn) => turn.id === targetId)) {
    return updateTurn(state, targetId, (turn) => addAgentMessage(turn, action));
  }
  const target = activeTurn(state);
  return target ? updateTurn(state, target.id, (turn) => addAgentMessage(turn, action)) : state;
}

function addAgentMessage(
  turn: ConversationTurn,
  action: Extract<ConversationAction, { type: "message.created" }>,
): ConversationTurn {
  const message: AgentMessage = {
    id: action.id,
    text: action.text,
    ...(action.sender ? { sender: action.sender } : {}),
    ...(action.recipient ? { recipient: action.recipient } : {}),
    ...(action.timestamp ? { timestamp: action.timestamp } : {}),
  };
  if (turn.items.some(
    (item) => item.type === "agent-message" && item.message.id === message.id,
  )) {
    return turn;
  }
  return { ...turn, items: [...turn.items, { type: "agent-message", message }] };
}

function updateUserTimestamp(
  state: ConversationState,
  action: Extract<ConversationAction, { type: "message.created" }>,
): ConversationState {
  if (!action.timestamp) {
    return state;
  }
  const targetId = action.turnId ?? state.activeTurnId;
  if (!targetId || !state.turns.some((turn) => turn.id === targetId)) {
    return state;
  }
  return updateTurn(state, targetId, (turn) => ({
    ...turn,
    userTimestamp: action.timestamp,
  }));
}

function upsertAgent(
  agents: AgentActivity[],
  update: AgentActivity,
): AgentActivity[] {
  const existing = agents.find((agent) => agent.label === update.label);
  if (!existing) {
    return [...agents, update];
  }
  return agents.map((agent) =>
    agent.label === update.label ? { ...agent, ...update } : agent,
  );
}

function activeTurn(state: ConversationState): ConversationTurn | undefined {
  return state.turns.find((turn) => turn.id === state.activeTurnId);
}

function findTurnWithTool(
  state: ConversationState,
  callId: string,
): ConversationTurn | undefined {
  return [...state.turns].reverse().find((turn) =>
    toolsFromTurnItems(turn.items).some((tool) => tool.callId === callId));
}

function updateActiveTurn(
  state: ConversationState,
  update: (turn: ConversationTurn) => ConversationTurn,
  activeId = state.activeTurnId,
): ConversationState {
  if (!activeId) {
    return state;
  }
  return updateTurn(state, activeId, update);
}

function finishActiveTurn(state: ConversationState): ConversationState {
  return { ...state, activeTurnId: undefined };
}

function updateTurn(
  state: ConversationState,
  turnId: string,
  update: (turn: ConversationTurn) => ConversationTurn,
): ConversationState {
  return {
    ...state,
    turns: state.turns.map((turn) => (turn.id === turnId ? update(turn) : turn)),
  };
}

function eventBelongsToSelectedAgent(
  state: ConversationState,
  agentLabel: string | undefined,
): boolean {
  return agentLabel === undefined || agentLabel === state.selectedAgentLabel;
}

function selectedAgentForTeam(
  currentLabel: string,
  agents: ConversationState["teamAgents"],
): string {
  if (agents.some((agent) => agent.label === currentLabel)) {
    return currentLabel;
  }
  return agents.find((agent) => agent.parent === undefined)?.label
    ?? agents[0]?.label
    ?? currentLabel;
}
