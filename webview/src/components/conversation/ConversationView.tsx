import { useEffect, useState, type ReactElement } from "react";

import type {
  AgentActivity,
  CommandOutputRecord,
  ConversationTurn,
  ConversationTimelineItem,
  ToolActivity,
  UncommittedSubmission,
} from "../../../../src/shared/features/conversation/conversationTypes";
import {
  assistantTextFromTurnItems,
  toolsFromTurnItems,
} from "../../../../src/shared/features/conversation/conversationTypes";
import type { ChangePreview } from "../../../../src/shared/features/changeReview/changePreviewModel";
import type { ChangeReviewModel } from "../../../../src/shared/features/changeReview/changeReviewModel";
import {
  formatRuntimeElapsed,
  type RuntimeActivityState,
} from "../../../../src/shared/features/runtimeActivity/runtimeActivityModel";
import { AgentActivityRecordList } from "./AgentActivityRecordList";
import { CommandOutputEntry } from "../command/CommandOutputList";
import { MarkdownMessage } from "./MarkdownMessage";
import {
  TurnWorkTrace,
} from "./TurnWorkTrace";
import { presentTurnItems } from "../../../../src/shared/features/conversation/turnPresentation";
import { DiffHoverPreview } from "../changeReview/DiffHoverPreview";
import { Button } from "../primitives/Button";
import { CopyButton } from "../primitives/CopyButton";
import { Icon } from "../primitives/Icon";

export type ConversationViewProps = {
  agents: AgentActivity[];
  changeReview: ChangeReviewModel;
  commandOutputs: readonly CommandOutputRecord[];
  runtimeActivity: RuntimeActivityState;
  onDeleteCommandOutput: (id: string) => void;
  onOpenFile: (path: string) => void;
  onReview: (path: string) => void;
  onRequestPreview: (changeId: string) => void;
  uncommittedSubmissions: readonly UncommittedSubmission[];
  previews: Readonly<Record<string, ChangePreview>>;
  timeline: readonly ConversationTimelineItem[];
  turns: ConversationTurn[];
};

/**
 * Renders Sagent's presentation read model. Runtime ownership stays in the
 * extension host and Sagent; this component only composes visible activity.
 */
export function ConversationView({
  agents,
  changeReview,
  commandOutputs,
  onDeleteCommandOutput,
  runtimeActivity,
  onOpenFile,
  onReview,
  onRequestPreview,
  uncommittedSubmissions,
  previews,
  timeline,
  turns,
}: ConversationViewProps): ReactElement {
  const turnsById = new Map(turns.map((turn) => [turn.id, turn]));
  const commandOutputsById = new Map(commandOutputs.map((output) => [output.id, output]));
  const hasRunningTurn = turns.some(
    (turn) => turn.state === "running",
  );
  const latestAssistantTurnId = [...turns]
    .reverse()
    .find((turn) =>
      turn.state === "completed" && assistantTextFromTurnItems(turn.items))?.id;

  return (
    <>
      {agents.length > 0 && <AgentActivityPanel agents={agents} />}
      {timeline.map((item) => {
        if (item.type === "turn") {
          const turn = turnsById.get(item.id);
          if (!turn) {
            return null;
          }
          return (
            <TurnView
              changeReview={changeReview}
              runtimeActivity={runtimeActivity}
              key={`${item.type}-${item.id}`}
              onOpenFile={onOpenFile}
              onRequestPreview={onRequestPreview}
              onReview={onReview}
              previews={previews}
              persistentAssistantCopy={
                !hasRunningTurn && latestAssistantTurnId === turn.id
              }
              turn={turn}
            />
          );
        }
        const output = commandOutputsById.get(item.id);
        if (!output) {
          return null;
        }
        return (
          <section
            aria-label="Sagent command output"
            className="command-output-list"
            key={`${item.type}-${item.id}`}
          >
            <CommandOutputEntry
              onDelete={() => onDeleteCommandOutput(output.id)}
              output={output}
            />
          </section>
        );
      })}
      {uncommittedSubmissions.map((submission) => (
        <section
          aria-label={submission.status === "failed"
            ? "Failed Sagent submission"
            : "Pending Sagent submission"}
          className="mx-3 mb-3 rounded-md border border-sagent-border bg-sagent-raised-surface px-3 py-2"
          key={submission.id}
        >
          <div className="text-xs text-sagent-muted-foreground">
            {submission.status === "failed"
              ? `Not sent to ${submission.agentLabel}`
              : submission.mode === "queued"
              ? `Queued for ${submission.agentLabel}`
              : submission.mode === "deferred"
                ? `Deferred for ${submission.agentLabel}`
                : `Sending to ${submission.agentLabel}`}
          </div>
          <div className="mt-1 whitespace-pre-wrap text-sm">{submission.text}</div>
          {submission.error && (
            <div className="mt-1 text-xs text-[var(--vscode-errorForeground)]">
              {submission.error}
            </div>
          )}
        </section>
      ))}
    </>
  );
}

function TurnView({
  changeReview,
  runtimeActivity,
  onOpenFile,
  onRequestPreview,
  onReview,
  persistentAssistantCopy,
  previews,
  turn,
}: {
  changeReview: ChangeReviewModel;
  runtimeActivity: RuntimeActivityState;
  onOpenFile: (path: string) => void;
  onRequestPreview: (changeId: string) => void;
  onReview: (path: string) => void;
  persistentAssistantCopy: boolean;
  previews: Readonly<Record<string, ChangePreview>>;
  turn: ConversationTurn;
}): ReactElement {
  const assistantText = assistantTextFromTurnItems(turn.items);
  const tools = toolsFromTurnItems(turn.items);
  const { finalAssistant, workItems } = presentTurnItems(turn.items);
  return (
    <article className="turn" data-turn-id={turn.id}>
      <div className="user-message-group copy-hover-target">
        <div className="user-message">
        <div className="message-text" data-chat-selection>{turn.userText}</div>
        </div>
        <div className="user-message-actions" aria-label="User input actions">
          <div className="message-actions">
            <MessageTimestamp timestamp={turn.userTimestamp} />
            <CopyButton className="message-action-button" label="Copy user input" text={turn.userText} />
          </div>
        </div>
      </div>

      <div className="assistant-message" aria-label="Sagent response" data-chat-selection>
        <div className="assistant-message-header">
          <div
            className="message-label assistant-message-label"
            title={modelIdentityLabel(turn.modelIdentity)}
          >
            {modelIdentityLabel(turn.modelIdentity)}
          </div>
          <TurnRuntimeSummary runtimeActivity={runtimeActivity} turn={turn} />
        </div>
        <TurnWorkTrace
          items={workItems}
          onOpenFile={onOpenFile}
          onReview={onReview}
          running={turn.state === "running"}
        />
        {finalAssistant && (
          <div className="assistant-output-copy-surface copy-hover-target">
            <MarkdownMessage
              content={finalAssistant.text}
              isStreaming={turn.state === "running"}
            />
            {turn.state === "completed" && assistantText && (
            <div className="message-actions" aria-label="Agent output actions">
              <CopyButton
                className="message-action-button"
                label="Copy agent output"
                persistent={persistentAssistantCopy}
                text={assistantText}
              />
              <MessageTimestamp timestamp={turn.assistantTimestamp} />
            </div>
            )}
          </div>
        )}
      </div>

      {tools.some(isCompletedFileChange) && (
        <details className="activity-panel">
          <summary>
            Changes ({tools.filter(isCompletedFileChange).length})
          </summary>
          <div className="activity-content">
            <ul className="change-file-list">
              {tools.filter(isCompletedFileChange).map((tool) => {
                const path = tool.path!;
                const changeId = findChangeId(changeReview, tool.callId);
                return (
                  <li key={tool.callId}>
                    <DiffHoverPreview
                      onRequest={() => {
                        if (changeId) {
                          onRequestPreview(changeId);
                        }
                      }}
                      preview={changeId ? previews[changeId] : undefined}
                    >
                      <Button
                        aria-label={`Review changes for ${path}`}
                        className="review-link"
                        onClick={() => onReview(path)}
                        variant="ghost"
                      >
                        <Icon name="diff" />
                        <span>{path}</span>
                      </Button>
                    </DiffHoverPreview>
                  </li>
                );
              })}
            </ul>
          </div>
        </details>
      )}

      {turn.error && <div className="error-message">{turn.error}</div>}
    </article>
  );
}

function modelIdentityLabel(
  identity: ConversationTurn["modelIdentity"],
): string {
  if (!identity) {
    return "Assistant";
  }
  return identity.provider
    ? `${identity.provider}/${identity.model}`
    : identity.model;
}

function MessageTimestamp({ timestamp }: { timestamp?: string }): ReactElement | null {
  if (!timestamp) {
    return null;
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return (
    <time
      className="message-timestamp copy-hover-action"
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
    >
      {date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

function TurnRuntimeSummary({
  runtimeActivity,
  turn,
}: {
  readonly runtimeActivity: RuntimeActivityState;
  readonly turn: ConversationTurn;
}): ReactElement | null {
  const activeTurn = runtimeActivity.activeTurn;
  const isActive =
    turn.state === "running"
    && activeTurn !== undefined
    && (activeTurn.turnId === undefined || activeTurn.turnId === turn.id);
  const startedAtMs = turn.startedAtMs ?? (isActive ? activeTurn?.startedAtMs : undefined);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isActive) {
      return;
    }
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  if (startedAtMs === undefined) {
    return null;
  }
  const seconds = isActive
    ? Math.max(0, (nowMs - startedAtMs) / 1_000)
    : turn.elapsedSeconds;
  if (seconds === undefined) {
    return null;
  }
  return (
    <div className="turn-runtime-summary" aria-live={isActive ? "polite" : undefined}>
      {isActive && <span className="turn-runtime-spinner" aria-hidden="true">◌</span>}
      <span>Worked for {formatRuntimeElapsed(seconds)}</span>
    </div>
  );
}

function findChangeId(model: ChangeReviewModel, callId: string): string | undefined {
  if (model.status !== "review") {
    return undefined;
  }
  for (const group of model.groups) {
    const file = group.files.find((candidate) => candidate.id === `tool-${callId}`);
    if (file) {
      return file.id;
    }
  }
  return undefined;
}

function isCompletedFileChange(tool: ToolActivity): boolean {
  return (
    tool.state === "completed"
    && (tool.name === "Edit" || tool.name === "Write")
    && tool.path !== undefined
  );
}

function AgentActivityPanel({ agents }: { agents: AgentActivity[] }): ReactElement {
  return (
    <section className="agents-panel" aria-label="Sagent agents">
      <div className="agents-heading">Agents</div>
      <div className="agents-list">
        {agents.map((agent) => (
          <div className="agent-entry" key={agent.label}>
            <div className="agent-row">
              <span className="agent-indicator" data-state={agent.state} aria-hidden="true" />
              <span className="agent-label">{agent.label}</span>
              <span className="agent-event">{agent.lastEvent}</span>
            </div>
            {agent.text && <div className="agent-detail">{agent.text}</div>}
            {agent.records && <AgentActivityRecordList records={agent.records} />}
          </div>
        ))}
      </div>
    </section>
  );
}
