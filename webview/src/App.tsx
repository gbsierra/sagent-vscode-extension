import { useEffect, useState, type ReactElement } from "react";

import {
  createInitialConversationState,
  type ConversationState,
  type ConversationTurn,
  type ConversationTurnItem,
} from "../../src/shared/features/conversation/conversationTypes";
import { createChangeReviewModel } from "../../src/shared/features/changeReview/changeReviewModel";
import type { ChangePreview } from "../../src/shared/features/changeReview/changePreviewModel";
import { createInitialSessionNavigationState } from "../../src/shared/features/sessionNavigation";
import type {
  ExtensionToWebviewMessage,
  WebviewToExtensionMessage,
} from "../../src/shared/protocols/webviewProtocol";
import { Composer } from "./components/composer/Composer";
import { ConversationView } from "./components/conversation/ConversationView";
import type { ModelSettingsAction } from "../../src/shared/features/modelSettings/modelSettingsContract";
import { ModelSettingsDialog } from "./components/modelSettings/ModelSettingsDialog";
import { ConfigureProvidersDialog } from "./components/modelSettings/ConfigureProvidersDialog";
import { ConfigureCustomDialog } from "./components/modelSettings/ConfigureCustomDialog";
import { RekursivDialog } from "./components/rekursiv/RekursivDialog";
import { Button } from "./components/primitives/Button";
import { Icon } from "./components/primitives/Icon";
import sagentLogoUrl from "../../media/sagent-logo.png";
import { useConversationScroll } from "./components/conversation/useConversationScroll";
import type { ComposerSelection } from "../../src/shared/features/conversation/composerSelection";
import { SelectionAction } from "./components/conversation/SelectionAction";

type VsCodeApi = {
  getState(): ConversationState | undefined;
  setState(state: ConversationState): void;
  postMessage(message: WebviewToExtensionMessage): void;
};

declare function acquireVsCodeApi<T>(): T;

const vscode = acquireVsCodeApi<VsCodeApi>();

export function App(): ReactElement {
  const [state, setState] = useState<ConversationState>(
    () => normalizeConversationState(vscode.getState()),
  );
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [modelSettingsAnchor, setModelSettingsAnchor] = useState<HTMLElement | null>(null);
  const [configureProvidersOpen, setConfigureProvidersOpen] = useState(false);
  const [configureProvidersAnchor, setConfigureProvidersAnchor] = useState<HTMLElement | null>(null);
  const [configureCustomOpen, setConfigureCustomOpen] = useState(false);
  const [configureCustomAnchor, setConfigureCustomAnchor] = useState<HTMLElement | null>(null);
  const [rekursivSettingsOpen, setRekursivSettingsOpen] = useState(false);
  const [rekursivSettingsAnchor, setRekursivSettingsAnchor] = useState<HTMLButtonElement | null>(null);
  const [changePreviews, setChangePreviews] = useState<Record<string, ChangePreview>>({});
  const [composerAnnotations, setComposerAnnotations] = useState<ComposerSelection[]>([]);
  const {
    containerRef: conversationRef,
    contentRef: conversationContentRef,
    showScrollToLatest,
    scrollToLatest,
  } = useConversationScroll(state);

  useEffect(() => {
    const handleMessage = (event: MessageEvent<ExtensionToWebviewMessage>) => {
      if (event.data.type === "state") {
        setState(event.data.state);
      } else if (event.data.type === "change-preview") {
        const preview = event.data.preview;
        setChangePreviews((previews) => ({
          ...previews,
          [preview.changeId]: preview,
        }));
      } else if (event.data.type === "composer.insert") {
        const insertion = event.data;
        setComposerAnnotations((annotations) => [
          ...annotations,
          {
            text: insertion.text,
            source: insertion.source,
            label: insertion.label,
            languageId: insertion.languageId,
            filePath: insertion.filePath,
            startLine: insertion.startLine,
            endLine: insertion.endLine,
          },
        ]);
      }
    };

    window.addEventListener("message", handleMessage);
    vscode.postMessage({ type: "ready" });
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  useEffect(() => {
    vscode.setState(state);
  }, [state]);

  const isBusy = ["starting", "working", "cancelling"].includes(state.connection);
  const selectedAgent = state.teamAgents.find(
    (agent) => agent.label === state.selectedAgentLabel,
  );
  const activeSession = state.sessionNavigation.sessions.find(
    (session) => session.path === state.sessionPath,
  );
  const canSendToSelectedAgent = selectedAgent !== undefined;
  const inputDisabled =
    ["starting", "disconnected", "error"].includes(state.connection)
    || !canSendToSelectedAgent;
  return (
    <div className="sagent-app">
      {(state.connection === "error" || state.connection === "disconnected") && (
        <header className="app-header">
          <Button onClick={() => vscode.postMessage({ type: "retry" })}>
            <Icon name="refresh" />
            Reconnect
          </Button>
        </header>
      )}

      <div className="workspace-content">
        <main className="conversation" ref={conversationRef} aria-live="polite">
          <div className="conversation-content" ref={conversationContentRef}>
            {state.timeline.length === 0
              && state.uncommittedSubmissions.length === 0
              && state.connection !== "error" ? (
              <Welcome />
            ) : (
              <SelectionAction
                onAdd={(selection) => setComposerAnnotations((annotations) => [...annotations, selection])}
              >
                <ConversationView
                  agents={state.agents}
                  changeReview={state.changeReview}
                  commandOutputs={state.commandOutputs}
                  onDeleteCommandOutput={(id) =>
                    vscode.postMessage({ type: "remove-command-output", id })
                  }
                  runtimeActivity={state.runtimeActivity}
                  onOpenFile={(path) => vscode.postMessage({ type: "open-file", path })}
                  onRequestPreview={(changeId) =>
                    vscode.postMessage({ type: "preview-change", changeId })
                  }
                  uncommittedSubmissions={state.uncommittedSubmissions}
                  onReview={(path) => vscode.postMessage({ type: "review", path })}
                  previews={changePreviews}
                  timeline={state.timeline}
                  turns={state.turns}
                />
              </SelectionAction>
            )}
            {state.lastError && <div className="error-message">{state.lastError}</div>}
          </div>
          {showScrollToLatest && (
            <button
              aria-label="Jump to latest"
              className="scroll-to-latest"
              onClick={scrollToLatest}
              title="Jump to latest"
              type="button"
            >
              <Icon name="chevron-down" />
            </button>
          )}
        </main>
      </div>

      <Composer
        agentLabel={state.selectedAgentLabel}
        busy={isBusy}
        cancelling={state.connection === "cancelling"}
        disabled={inputDisabled}
        error={state.connection === "error" ? state.lastError : undefined}
        sessionKey={state.sessionPath}
        sessionLabel={activeSession?.title ?? "Current session"}
        onCancel={() => vscode.postMessage({ type: "cancel" })}
        annotations={composerAnnotations}
        onRemoveAnnotations={(source) => {
          setComposerAnnotations((annotations) => annotations.filter((annotation) => annotation.source !== source));
        }}
        onOpenModelSettings={(anchor) => {
          setModelSettingsAnchor(anchor);
          setModelSettingsOpen(true);
        }}
        modelLabel={modelButtonLabel(state)}
        modelDiagnostics={modelDiagnostics(state)}
        modelSettingsAvailable={state.modelSettings !== undefined}
        onOpenRekursivSettings={(anchor) => {
          setRekursivSettingsAnchor(anchor);
          setRekursivSettingsOpen(true);
        }}
        rekursivLabel={state.rekursivContext?.mode === "rekursiv" ? "Rekursiv" : "Standard"}
        commandDescriptors={state.commandDescriptors}
        onSubmit={(text) => {
          setComposerAnnotations([]);
          if (composerAnnotations.length === 0 && text.trimStart().startsWith("/")) {
            vscode.postMessage({ type: "command", line: text });
          } else {
            vscode.postMessage({ type: "send", text });
          }
        }}
      />

      {state.modelSettings && (
        <ModelSettingsDialog
          open={modelSettingsOpen}
          anchor={modelSettingsAnchor}
          snapshot={state.modelSettings}
          onOpenAddProvider={(anchor) => {
            setModelSettingsOpen(false);
            setConfigureProvidersAnchor(anchor);
            setConfigureProvidersOpen(true);
          }}
          onConfigureCustom={() => {
            setModelSettingsOpen(false);
            setConfigureCustomAnchor(modelSettingsAnchor);
            setConfigureCustomOpen(true);
          }}
          onAction={(action) => handleModelSettingsAction(action, vscode)}
          onClose={() => setModelSettingsOpen(false)}
        />
      )}
      {state.modelSettings && (
        <ConfigureProvidersDialog
          open={configureProvidersOpen}
          anchor={configureProvidersAnchor}
          allProviders={state.modelSettings.provider.allProviders}
          currentProvider={state.modelSettings.provider.currentProvider}
          onSelectProvider={(provider) => {
            handleModelSettingsAction(
              {
                type: "select-provider",
                scope: state.modelSettings?.selectedScope ?? "current-agent",
                provider,
              },
              vscode,
            );
          }}
          onConfigureCustom={() => {
            setConfigureProvidersOpen(false);
            setConfigureCustomAnchor(configureProvidersAnchor);
            setConfigureCustomOpen(true);
          }}
          onClose={() => setConfigureProvidersOpen(false)}
        />
      )}
      {state.modelSettings && (
        <ConfigureCustomDialog
          open={configureCustomOpen}
          anchor={configureCustomAnchor}
          customConfig={state.modelSettings.provider.customConfig}
          currentModel={state.modelSettings.model.currentModel}
          onSave={(config) => {
            handleModelSettingsAction(
              {
                type: "configure-custom-provider",
                scope: state.modelSettings?.selectedScope ?? "current-agent",
                baseUrl: config.baseUrl,
                apiKey: config.apiKey,
                model: config.model,
              },
              vscode,
            );
          }}
          onClose={() => setConfigureCustomOpen(false)}
        />
      )}
      <RekursivDialog
        anchor={rekursivSettingsAnchor}
        candidates={state.rekursivCandidates}
        context={state.rekursivContext}
        open={rekursivSettingsOpen}
        onClose={() => setRekursivSettingsOpen(false)}
        onDisable={() => {
          setRekursivSettingsOpen(false);
          vscode.postMessage({ type: "rekursiv.disable" });
        }}
        onSetup={(skills) => {
          setRekursivSettingsOpen(false);
          vscode.postMessage({ type: "rekursiv.setup", skills });
        }}
      />
    </div>
  );
}

function Welcome(): ReactElement {
  return (
    <div className="welcome">
      <img className="welcome-logo" src={sagentLogoUrl} alt="Sagent" />
      <h1>A harness for agent swarms.</h1>
      <p>Describe the problem. Let agents investigate, implement, and review the solution across your workspace.</p>
    </div>
  );
}

function normalizeConversationState(
  persistedState: ConversationState | undefined,
): ConversationState {
  if (!persistedState) {
    return createInitialConversationState();
  }
  return {
    ...persistedState,
    sessionNavigation:
      persistedState.sessionNavigation ?? createInitialSessionNavigationState(),
    teamOpen: persistedState.teamOpen ?? persistedState.teamAgents.length > 0,
    teamAgents: persistedState.teamAgents ?? [],
    selectedAgentLabel: persistedState.selectedAgentLabel ?? "Agent",
    runtimeActivity: persistedState.runtimeActivity ?? createInitialConversationState().runtimeActivity,
    commandDescriptors: persistedState.commandDescriptors ?? [],
    commandOutputs: persistedState.commandOutputs ?? [],
    uncommittedSubmissions: persistedState.uncommittedSubmissions ?? [],
    rekursivCandidates: persistedState.rekursivCandidates ?? [],
    timeline: persistedState.timeline ?? legacyTimeline(persistedState),
    changeReview:
      persistedState.changeReview ?? createChangeReviewModel([]),
    agents: persistedState.agents ?? [],
    turns: persistedState.turns.map(normalizeTurn),
  };
}

type LegacyTurn = ConversationTurn & {
  assistantText?: string;
  thinkingText?: string;
  thinkingStreamText?: string;
  agentMessages?: Array<{
    id: string;
    text: string;
    sender?: string;
    recipient?: string;
    timestamp?: string;
  }>;
  tools?: Array<Extract<ConversationTurnItem, { type: "tool" }>["activity"]>;
  changedFiles?: string[];
};

function normalizeTurn(turn: ConversationTurn): ConversationTurn {
  const legacy = turn as LegacyTurn;
  let items = [...(turn.items ?? [])];
  if (items.length === 0) {
    items = [
      ...(legacy.tools ?? []).map((activity) => ({
        type: "tool" as const,
        activity,
      })),
      ...(legacy.assistantText
        ? [{ type: "assistant" as const, id: "legacy-assistant", text: legacy.assistantText }]
        : []),
    ];
  }
  const compatibilityWork: ConversationTurnItem[] = [];
  if (legacy.thinkingText && !items.some((item) => item.type === "thinking")) {
    compatibilityWork.push({
      type: "thinking",
      id: "legacy-thinking",
      text: legacy.thinkingText,
      streaming: Boolean(legacy.thinkingStreamText),
    });
  }
  for (const message of legacy.agentMessages ?? []) {
    if (!items.some(
      (item) => item.type === "agent-message" && item.message.id === message.id,
    )) {
      compatibilityWork.push({ type: "agent-message", message });
    }
  }
  const last = items[items.length - 1];
  if (compatibilityWork.length > 0) {
    items = last?.type === "assistant"
      ? [...items.slice(0, -1), ...compatibilityWork, last]
      : [...items, ...compatibilityWork];
  }
  const {
    assistantText: _assistantText,
    thinkingText: _thinkingText,
    thinkingStreamText: _thinkingStreamText,
    agentMessages: _agentMessages,
    tools: _tools,
    changedFiles: _changedFiles,
    ...current
  } = legacy;
  return { ...current, items };
}

function legacyTimeline(state: ConversationState): ConversationState["timeline"] {
  return [
    ...state.turns.map((turn) => ({ type: "turn" as const, id: turn.id })),
    ...state.commandOutputs.map((output) => ({ type: "command" as const, id: output.id })),
  ];
}

function handleModelSettingsAction(
  action: ModelSettingsAction,
  api: VsCodeApi,
): void {
  if (action.type === "refresh") {
    api.postMessage({ type: "refresh-model-settings" });
    return;
  }
  api.postMessage({
    type: "model-settings",
    scope: action.scope,
    action,
  });
}

function modelButtonLabel(state: ConversationState): string {
  const snapshot = state.modelSettings;
  if (!snapshot) {
    return "Model";
  }
  return `${snapshot.provider.currentProvider}/${snapshot.model.currentModel} (${snapshot.settings.thinkingEffort})`;
}

function modelDiagnostics(state: ConversationState): string | undefined {
  const snapshot = state.modelSettings;
  const diagnostics = snapshot?.diagnostics;
  if (!diagnostics) {
    return undefined;
  }
  const lines = [
    `Model: ${diagnostics.model}`,
    `Context: ${diagnostics.context}`,
    `Reasoning: ${diagnostics.thinking.effort}`,
    `Budget: ${diagnostics.thinking.budget}`,
    `Output: ${diagnostics.thinking.output}`,
    `Service tier: ${diagnostics.serviceTier}`,
    `Cache: ${diagnostics.cacheTtlSeconds}s`,
    `Limits: ${diagnostics.limits.maxRequestTokens} request / ${diagnostics.limits.maxResponseTokens} response tokens`,
  ];
  if (snapshot?.usage?.summary) {
    lines.push(`Usage: ${snapshot.usage.summary}`);
  }
  return lines.join("\n");
}
