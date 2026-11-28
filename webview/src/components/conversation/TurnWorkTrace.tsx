import type { ReactElement } from "react";

import type {
  AgentMessage,
  ConversationTurnItem,
  ToolActivity,
} from "../../../../src/shared/features/conversation/conversationTypes";
import { Button } from "../primitives/Button";
import { CopyButton } from "../primitives/CopyButton";
import { Icon } from "../primitives/Icon";
import { MarkdownMessage } from "./MarkdownMessage";

export function TurnWorkTrace({
  items,
  onOpenFile,
  onReview,
  running,
}: {
  items: readonly ConversationTurnItem[];
  onOpenFile: (path: string) => void;
  onReview: (path: string) => void;
  running: boolean;
}): ReactElement | null {
  if (items.length === 0) {
    return null;
  }
  return (
    <details className="activity-panel work-trace" open={running}>
      <summary>{running ? "Working…" : "Work"}</summary>
      <div className="activity-content work-trace-items">
        {items.map((item) => (
          <TurnWorkItem
            item={item}
            key={turnItemKey(item)}
            onOpenFile={onOpenFile}
            onReview={onReview}
          />
        ))}
      </div>
    </details>
  );
}

function TurnWorkItem({
  item,
  onOpenFile,
  onReview,
}: {
  item: ConversationTurnItem;
  onOpenFile: (path: string) => void;
  onReview: (path: string) => void;
}): ReactElement {
  switch (item.type) {
    case "assistant":
      return (
        <div className="work-trace-entry work-trace-narration">
          <div className="message-label">Assistant</div>
          <MarkdownMessage content={item.text} isStreaming={false} />
        </div>
      );
    case "thinking":
      return (
        <div className="work-trace-entry work-trace-thinking">
          <div className="message-label">Reasoning</div>
          <MarkdownMessage content={item.text} isStreaming={item.streaming} />
        </div>
      );
    case "agent-message":
      return <AgentMessageView message={item.message} />;
    case "tool":
      return (
        <ToolActivityView
          activity={item.activity}
          onOpenFile={onOpenFile}
          onReview={onReview}
        />
      );
  }
}

function AgentMessageView({ message }: { message: AgentMessage }): ReactElement {
  return (
    <div className="agent-message work-trace-entry" data-chat-selection>
      <div className="message-label">
        {message.sender ?? "Agent"}
        {message.recipient ? ` → ${message.recipient}` : ""}
      </div>
      <MarkdownMessage content={message.text} />
    </div>
  );
}

function ToolActivityView({
  activity,
  onOpenFile,
  onReview,
}: {
  activity: ToolActivity;
  onOpenFile: (path: string) => void;
  onReview: (path: string) => void;
}): ReactElement {
  const stateLabel = activity.state === "running" ? "Running" : activity.state;
  const invocation = toolInvocationLabel(activity);

  return (
    <details className="tool-activity work-trace-entry">
      <summary className="tool-summary-row">
        <span className="tool-invocation" title={invocation}>{invocation}</span>
        <span className="tool-state">{stateLabel}</span>
      </summary>
      <div className="tool-details">
        {activity.text !== undefined && (
          <div className="tool-result-shell copy-hover-target">
            <CopyButton
              className="tool-output-copy-button"
              label="Copy tool output"
              text={activity.text}
            />
            <div className="tool-result">{activity.text}</div>
          </div>
        )}
        {activity.path && (
          <div className="tool-file-actions">
            <Button
              aria-label={`Open ${activity.path}`}
              className="review-link"
              onClick={() => onOpenFile(activity.path!)}
              title={`Open ${activity.path}`}
              variant="ghost"
            >
              <Icon name="file" />
              <span>{activity.path}</span>
            </Button>
            <Button
              aria-label={`Review changes for ${activity.path}`}
              className="review-link"
              onClick={() => onReview(activity.path!)}
              variant="ghost"
            >
              <Icon name="diff" />
              Review diff
            </Button>
          </div>
        )}
      </div>
    </details>
  );
}

function turnItemKey(item: ConversationTurnItem): string {
  switch (item.type) {
    case "assistant": return `assistant-${item.id}`;
    case "thinking": return `thinking-${item.id}`;
    case "agent-message": return `agent-${item.message.id}`;
    case "tool": return `tool-${item.activity.callId}`;
  }
}

function toolInvocationLabel(activity: ToolActivity): string {
  const argumentsValue = activity.arguments ?? {};
  if (activity.name === "Bash" && typeof argumentsValue.command === "string") {
    return argumentsValue.command;
  }
  if (activity.path) {
    return activity.path;
  }
  if (typeof argumentsValue.file_path === "string") {
    return argumentsValue.file_path;
  }
  if (activity.name === "WebSearch" && typeof argumentsValue.query === "string") {
    return argumentsValue.query;
  }
  if (activity.name === "WebFetch" && typeof argumentsValue.url === "string") {
    return argumentsValue.url;
  }
  return activity.summary || activity.name;
}
