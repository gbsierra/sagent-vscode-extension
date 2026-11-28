import * as vscode from "vscode";
import * as net from "node:net";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import {
  ConversationStore,
  type ConversationAction,
} from "../../state/conversationStore";
import { SagentClient, SagentExecutableMissingError } from "../../sagent/sagentClient";
import {
  nativeRuntimeActions,
  nativeRuntimeActivityEvent,
} from "../../sagent/adapters/nativeRuntimeAdapter";
import { projectNativeSession } from "../../sagent/adapters/nativeSessionProjection";
import { toolsFromTurnItems } from "../../../shared/features/conversation/conversationTypes";
import type { SagentEvent } from "../../../shared/protocols/sagentProtocol";
import type {
  ModelSettingsAction,
  ModelSettingsScope,
} from "../../../shared/features/modelSettings/modelSettingsContract";
import {
  parseProviderUsage,
  type SagentRekursivContext,
  type SagentRekursivSkillCandidate,
} from "../../../shared/protocols/sagentProtocol";
import {
  applyRuntimeActivityEvent,
  applyRuntimeSnapshot,
  setChangeReviewTargets,
  setTeamDiagnostics,
} from "../../../shared/features/runtimeActivity/runtimeActivityModel";
import {
  SagentChangeReviewService,
  type SagentChangeReviewTarget,
} from "../changeReview/changeReviewService";
import { toChangeReviewPresentationTarget } from "../../../shared/features/changeReview/changeReviewModel";
import { createSagentWebviewHtml } from "./chatWebviewHtml";
import { SagentSessionTreeDataProvider, type SagentSessionItem } from "./sessionTreeProvider";
import { SagentSwarmTreeDataProvider } from "./swarmTreeProvider";
import type { ExtensionToWebviewMessage } from "../../../shared/protocols/webviewProtocol";

const DEFAULT_TRACKINIZER_URL = "http://127.0.0.1:8765";

async function isUrlReachable(targetUrl: string, timeoutMs = 250): Promise<boolean> {
  try {
    const parsed = new URL(targetUrl);
    const host = parsed.hostname;
    if (!host) {
      return false;
    }
    const port = parsed.port ? parseInt(parsed.port, 10) : (parsed.protocol === "https:" ? 443 : 80);
    return await new Promise<boolean>((resolve) => {
      const socket = net.createConnection({ host, port }, () => {
        socket.destroy();
        resolve(true);
      });
      socket.setTimeout(timeoutMs);
      socket.on("timeout", () => {
        socket.destroy();
        resolve(false);
      });
      socket.on("error", () => {
        socket.destroy();
        resolve(false);
      });
    });
  } catch {
    return false;
  }
}

let nextCommandOutputId = 1;
export class SagentViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private readonly views = new Set<vscode.WebviewView>();
  private readonly client: SagentClient;
  private readonly changeReviewService = new SagentChangeReviewService();
  private store = new ConversationStore();
  private readonly eventSubscription: vscode.Disposable;
  private storeUnsubscribe: () => void;
  private readonly sessionStores = new Map<string, ConversationStore>();
  private readonly sessionChangeReviewTargets = new Map<string, Map<string, SagentChangeReviewTarget>>();
  private selectedSessionId: string | undefined;
  private readonly sessionTreeProvider: SagentSessionTreeDataProvider;
  private readonly swarmTreeProvider: SagentSwarmTreeDataProvider;
  private readonly viewSubscriptions = new Map<vscode.WebviewView, vscode.Disposable>();
  private readonly pendingComposerInsertions: ExtensionToWebviewMessage[] = [];
  private changeReviewTargets = new Map<string, SagentChangeReviewTarget>();
  private startPromise: Promise<void> | undefined;
  private readonly teamRefreshPromises = new Map<string, Promise<void>>();
  private readonly modelRoundIds = new Map<string, string>();
  private nextModelRoundId = 1;
  private daemonCapabilities: Record<string, boolean> = {};
  private agentSelectionRequest = 0;
  private sessionSelectionRequest = 0;

  public constructor(
    private readonly extensionUri: vscode.Uri,
    workspaceState: vscode.Memento,
  ) {
    this.client = new SagentClient(extensionUri);
    this.eventSubscription = this.client.onEvent((event) => this.handleSagentEvent(event));
    this.sessionTreeProvider = new SagentSessionTreeDataProvider(
      () => this.loadSessionsForTree(),
      () => this.start(),
      workspaceState,
    );
    this.swarmTreeProvider = new SagentSwarmTreeDataProvider(() => this.start());
    this.storeUnsubscribe = this.subscribeToStore(this.store);
  }

  private subscribeToStore(store: ConversationStore): () => void {
    return store.subscribe((state) => {
      this.sessionTreeProvider.setActivePath(state.sessionPath);
      this.swarmTreeProvider.update(state.teamAgents, state.selectedAgentLabel);
      this.post({ type: "state", state });
    });
  }

  private storeFor(sessionId = this.selectedSessionId): ConversationStore {
    if (!sessionId) {
      return this.store;
    }
    const existing = this.sessionStores.get(sessionId);
    if (existing) {
      return existing;
    }
    const created = new ConversationStore();
    this.sessionStores.set(sessionId, created);
    return created;
  }

  private activateSession(sessionId: string): ConversationStore {
    const store = this.storeFor(sessionId);
    if (this.store !== store) {
      this.storeUnsubscribe();
      this.store = store;
      this.storeUnsubscribe = this.subscribeToStore(store);
    }
    this.selectedSessionId = sessionId;
    this.changeReviewTargets = this.sessionChangeReviewTargets.get(sessionId) ?? new Map();
    this.sessionChangeReviewTargets.set(sessionId, this.changeReviewTargets);
    this.post({ type: "state", state: store.getState() });
    return store;
  }

  public getSessionTreeDataProvider(): SagentSessionTreeDataProvider {
    return this.sessionTreeProvider;
  }

  public getSwarmTreeDataProvider(): SagentSwarmTreeDataProvider {
    return this.swarmTreeProvider;
  }

  public resolveWebviewView(view: vscode.WebviewView): void {
    this.viewSubscriptions.get(view)?.dispose();
    this.views.add(view);
    view.webview.options = { enableScripts: true };
    view.webview.html = createSagentWebviewHtml(view.webview, this.extensionUri);
    const messageSubscription = view.webview.onDidReceiveMessage((message: unknown) => {
      void this.handleMessage(message);
    });
    const viewDisposeSubscription = view.onDidDispose(() => {
      this.views.delete(view);
      this.viewSubscriptions.delete(view);
      messageSubscription.dispose();
    });
    this.viewSubscriptions.set(
      view,
      new vscode.Disposable(() => {
        messageSubscription.dispose();
        viewDisposeSubscription.dispose();
      }),
    );
    this.post({ type: "state", state: this.store.getState() });
  }

  public async open(): Promise<void> {
    for (const view of this.views) {
      view.show(false);
    }
    try {
      await vscode.commands.executeCommand("sagent.chatSecondary.focus");
    } catch {
      try {
        await vscode.commands.executeCommand("workbench.view.extension.sagentSecondary");
      } catch {
        try {
          await vscode.commands.executeCommand("workbench.view.extension.sagent");
        } catch {
          // View cannot be revealed directly
        }
      }
    }
  }

  public dispose(): void {
    for (const subscription of this.viewSubscriptions.values()) {
      subscription.dispose();
    }
    this.viewSubscriptions.clear();
    this.views.clear();
    this.eventSubscription.dispose();
    this.storeUnsubscribe();
    this.sessionTreeProvider.dispose();
    this.swarmTreeProvider.dispose();
    this.client.dispose();
  }

  private async handleMessage(message: unknown): Promise<void> {
    if (!isMessage(message)) {
      return;
    }
    if (message.type === "ready") {
      this.post({ type: "state", state: this.store.getState() });
      while (this.pendingComposerInsertions.length > 0) {
        const insertion = this.pendingComposerInsertions.shift();
        if (insertion) {
          this.post(insertion);
        }
      }
      await this.start();
    } else if (message.type === "send" && typeof message.text === "string") {
      const mode = typeof message.mode === "string" && ["immediate", "queued", "deferred"].includes(message.mode)
        ? (message.mode as "immediate" | "queued" | "deferred")
        : undefined;
      await this.send(message.text, mode);
    } else if (message.type === "command" && typeof message.line === "string") {
      await this.executeCommand(message.line);
    } else if (message.type === "remove-command-output" && typeof message.id === "string") {
      this.store.dispatch({ type: "command.output.removed", id: message.id });
    } else if (message.type === "cancel") {
      await this.cancel();
    } else if (message.type === "retry") {
      this.client.dispose();
      await this.start(true);
    } else if (message.type === "select-session" && typeof message.path === "string") {
      await this.selectSession(message.path);
    } else if (message.type === "new-session") {
      await this.newSession();
    } else if (message.type === "refresh-sessions") {
      await this.refreshSessions();
    } else if (message.type === "select-agent" && typeof message.label === "string") {
      await this.selectAgent(message.label);
    } else if (message.type === "refresh-team") {
      await this.refreshTeamForView();
    } else if (message.type === "refresh-model-settings") {
      await this.refreshModelSettings();
    } else if (message.type === "rekursiv.setup") {
      if (Array.isArray(message.skills) && message.skills.every((skill) => typeof skill === "string")) {
        await this.setupRekursiv(message.skills);
      }
    } else if (message.type === "rekursiv.disable") {
      await this.disableRekursiv();
    } else if (
      message.type === "model-settings"
      && isModelSettingsScope(message.scope)
      && isModelSettingsAction(message.action)
    ) {
      await this.applyModelSettings(message.scope, message.action);
    } else if (message.type === "open-change" && typeof message.changeId === "string") {
      await this.openChange(message.changeId);
    } else if (message.type === "preview-change" && typeof message.changeId === "string") {
      await this.previewChange(message.changeId);
    } else if (message.type === "open-file" && typeof message.path === "string") {
      await this.openFile(message.path);
    } else if (message.type === "review" && typeof message.path === "string") {
      await this.openDiff(message.path);
    }
  }

  private async start(force = false, sessionPath?: string): Promise<void> {
    if (this.startPromise && !force) {
      await this.startPromise;
      return;
    }
    if (!force && this.store.getState().connection !== "disconnected") {
      return;
    }
    this.startPromise = this.startProcess(sessionPath);
    try {
      await this.startPromise;
    } finally {
      this.startPromise = undefined;
    }
  }

  private async startProcess(sessionPath?: string): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      this.store.dispatch({ type: "connection.error", message: "Open a workspace folder before starting Sagent." });
      return;
    }
    this.store.dispatch({ type: "connection.started" });
    try {
      this.client.start(folder.uri.fsPath);
      this.daemonCapabilities = {};
      const initResult = await this.client.initialize();
      const requiredCapabilities = ["sessions", "team", "nativeEvents", "nativeRecords"];
      const missingCapabilities = requiredCapabilities.filter(
        (capability) => initResult.capabilities[capability] !== true,
      );
      if (initResult.protocol !== "sagent/v2" || missingCapabilities.length > 0) {
        throw new Error(
          `Sagent daemon does not support the required native protocol `
          + `(received ${initResult.protocol || "unknown"}; `
          + `missing: ${missingCapabilities.join(", ") || "protocol version"}).`,
        );
      }
      this.daemonCapabilities = initResult.capabilities;
      const launch = this.client.getLaunchInfo();
      console.info(
        `[sagent] launch ${launch ? [launch.command, ...launch.arguments].join(" ") : "unknown"}`
        + (launch ? ` (cwd=${launch.cwd})` : "")
        + `; connected to ${initResult.implementation.name || "unknown"}`
        + ` ${initResult.implementation.version || "unknown"}`
        + (initResult.implementation.serverPath
          ? ` (${initResult.implementation.serverPath})`
          : ""),
      );
      const skills = initResult.capabilities.skills === true
        ? await this.client.getSkills()
        : [];

      const configuration = vscode.workspace.getConfiguration("sagent");
      const mode = configuration.get<string>("mode", "standard") === "rekursiv" ? "rekursiv" : "standard";
      const configuredSkillDirectories = configuration.get<string[]>("rekursivSkillDirectories", []);
      const trackinizerUrl = configuration.get<string>("trackinizerUrl", "") || DEFAULT_TRACKINIZER_URL;
      const isTrackinizerReachable = await isUrlReachable(trackinizerUrl);

      const trackinizerChecks = [
        {
          name: "Trackinizer server URL",
          status: isTrackinizerReachable ? "available" : "unavailable",
          detail: isTrackinizerReachable
            ? `Server is listening at ${trackinizerUrl}`
            : `Could not connect to ${trackinizerUrl}`,
        },
      ];

      const rekursivContext: SagentRekursivContext = {
        mode,
        orientation: mode === "rekursiv",
        skillDirectories: configuredSkillDirectories,
        skills,
        environment: {
          trackinizer: {
            status: isTrackinizerReachable ? "available" : "unavailable",
            url: trackinizerUrl,
            checks: trackinizerChecks,
          },
          wesearch: {
            status: "available",
            checks: [
              {
                name: "Wesearch native tools",
                status: "available",
                detail: "Wesearch is provided by Sagent's native research tools",
              },
            ],
          },
        },
      };

      this.store.dispatch({ type: "rekursiv.context.updated", context: rekursivContext });
      this.store.dispatch({
        type: "rekursiv.candidates.updated",
        candidates: discoverRekursivSkillCandidates(folder.uri.fsPath, this.extensionUri.fsPath),
      });
      await this.openSession(sessionPath);
    } catch (error) {
      if (error instanceof SagentExecutableMissingError && this.client.canInstallNativeSagent()) {
        const action = await vscode.window.showErrorMessage(
          error.message,
          "Install Sagent",
        );
        if (action === "Install Sagent") {
          try {
            await vscode.window.withProgress(
              {
                location: vscode.ProgressLocation.Notification,
                title: "Installing Sagent on this VS Code host…",
                cancellable: false,
              },
              () => this.client.installNativeSagent(folder.uri.fsPath),
            );
            void vscode.window.showInformationMessage(
              "Sagent was installed. Starting the native Sagent server…",
            );
            await this.startProcess(sessionPath);
          } catch (installError) {
            const message = errorMessage(installError);
            this.store.dispatch({ type: "connection.error", message });
            this.store.dispatch({ type: "sessions.failed", message });
          }
        } else {
          this.store.dispatch({ type: "connection.error", message: error.message });
          this.store.dispatch({ type: "sessions.failed", message: error.message });
        }
        return;
      }
      const message = errorMessage(error);
      this.store.dispatch({ type: "connection.error", message });
      this.store.dispatch({ type: "sessions.failed", message });
    }
  }

  private async setupRekursiv(skills: string[]): Promise<void> {
    if (["starting", "working", "cancelling"].includes(this.store.getState().connection)) {
      void vscode.window.showWarningMessage(
        "Wait for the current Sagent operation to finish before changing Rekursiv mode.",
      );
      return;
    }
    const candidates = discoverRekursivSkillCandidates(
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "",
      this.extensionUri.fsPath,
    );
    const selected = new Set(skills);
    if (skills.length === 0 || skills.some((id) => !candidates.some((candidate) => candidate.id === id))) {
      void vscode.window.showWarningMessage(
        "No valid native Rekursiv skill bundles were selected.",
      );
      return;
    }
    const configuration = vscode.workspace.getConfiguration("sagent");
    const trackinizerUrl = configuration.get<string>("trackinizerUrl", "") || DEFAULT_TRACKINIZER_URL;
    await configuration.update(
      "mode",
      "rekursiv",
      vscode.ConfigurationTarget.Workspace,
    );
    await configuration.update(
      "rekursivSkills",
      [...selected],
      vscode.ConfigurationTarget.Workspace,
    );
    await configuration.update(
      "trackinizerUrl",
      trackinizerUrl.trim() || DEFAULT_TRACKINIZER_URL,
      vscode.ConfigurationTarget.Workspace,
    );
    await this.restartSagent();
  }

  private async disableRekursiv(): Promise<void> {
    if (["starting", "working", "cancelling"].includes(this.store.getState().connection)) {
      void vscode.window.showWarningMessage(
        "Wait for the current Sagent operation to finish before changing Rekursiv mode.",
      );
      return;
    }
    await vscode.workspace.getConfiguration("sagent").update(
      "mode",
      "standard",
      vscode.ConfigurationTarget.Workspace,
    );
    await this.restartSagent();
  }

  private async restartSagent(): Promise<void> {
    const sessionPath = this.store.getState().sessionPath;
    this.client.dispose();
    await this.start(true, sessionPath);
  }

  public async selectSession(sessionPath?: string): Promise<void> {
    this.store.dispatch(
      sessionPath
        ? { type: "session.selection.started", sessionPath }
        : { type: "session.creation.started" },
    );
    const request = ++this.sessionSelectionRequest;
    try {
      if (!this.client.isRunning()) {
        await this.start(true, sessionPath);
        return;
      }
      await this.openSession(sessionPath, request);
    } catch (error) {
      if (request === this.sessionSelectionRequest) {
        this.store.dispatch({ type: "request.failed", message: errorMessage(error) });
        this.store.dispatch({ type: "sessions.failed", message: errorMessage(error) });
      }
    }
  }

  public async selectAgentFromTree(label: string): Promise<void> {
    await this.selectAgent(label);
  }

  public async newSession(): Promise<void> {
    await this.selectSession();
  }

  public async renameSession(item: SagentSessionItem): Promise<void> {
    await this.sessionTreeProvider.renameSession(item);
    await this.sessionTreeProvider.refresh();
  }

  /** Add the current public VS Code editor selection to the active composer. */
  public async addEditorSelectionToChat(uri?: vscode.Uri): Promise<void> {
    let editor = vscode.window.activeTextEditor;
    if (uri && (!editor || editor.document.uri.toString() !== uri.toString())) {
      editor = vscode.window.visibleTextEditors.find(
        (candidate) => candidate.document.uri.toString() === uri.toString(),
      );
    }
    if (!editor || editor.selection.isEmpty) {
      return;
    }
    const text = editor.document.getText(editor.selection);
    if (!text.trim()) {
      return;
    }

    await this.open();
    await this.start();
    const startLine = editor.selection.start.line + 1;
    const endLine = editor.selection.end.line + 1;
    const message: ExtensionToWebviewMessage = {
      type: "composer.insert",
      text,
      source: "editor",
      label: vscode.workspace.asRelativePath(editor.document.uri, false),
      languageId: editor.document.languageId,
      filePath: vscode.workspace.asRelativePath(editor.document.uri, false),
      startLine,
      endLine,
    };
    if (this.views.size === 0) {
      this.pendingComposerInsertions.push(message);
    } else {
      this.post(message);
    }
  }

  private async openSession(
    sessionPath?: string,
    request?: number,
  ): Promise<void> {
    const session = await this.client.openSession(sessionPath);
    const sessionId = session.sessionId ?? session.path;
    if (!sessionId) {
      throw new Error("Sagent did not return a sessionId");
    }
    if (request !== undefined && request !== this.sessionSelectionRequest) {
      return;
    }
    const store = this.activateSession(sessionId);
    const team = await this.client.getTeam(sessionId);
    if (request !== undefined && request !== this.sessionSelectionRequest) {
      return;
    }
    const rootAgent = team.agents.find((agent) => agent.parent === undefined);
    const agentState = rootAgent ?? session.agent;
    const agentLabel = agentState?.label ?? store.getState().selectedAgentLabel;
    const projection = projectNativeSession(session.nativeRecords, {
      agentLabel,
      active: agentState?.runtime
        ? agentState.runtime.busy
        : agentState?.running ?? session.running,
    });
    store.dispatch({
      type: "session.opened",
      path: session.path,
      turns: projection.turns,
      agentLabel,
    });
    store.dispatch({ type: "team.updated", team });
    const activity = setTeamDiagnostics(store.getState().runtimeActivity, team.agents);
    store.dispatch({
      type: "runtime.activity.updated",
      state: agentState?.runtime
        ? applyRuntimeSnapshot(activity, agentState.runtime)
        : activity,
    });
    this.updateChangeReview(projection.fileChanges, agentLabel, sessionId);
    await this.refreshCommands(rootAgent?.label ?? store.getState().selectedAgentLabel, sessionId);
    await this.refreshModelSettings(undefined, sessionId).catch((error) => {
      store.dispatch({ type: "request.failed", message: errorMessage(error) });
    });
    await this.loadSessionsForTree().catch(() => undefined);
    await this.sessionTreeProvider.refresh();
  }

  private async send(text: string, mode?: "immediate" | "queued" | "deferred"): Promise<void> {
    const connection = this.store.getState().connection;
    const sessionId = this.selectedSessionId;
    if (!sessionId || !text.trim() || connection === "disconnected" || connection === "error" || connection === "starting") {
      return;
    }
    const agentLabel = this.store.getState().selectedAgentLabel;
    try {
      const response = await this.client.sendMessage(
        text,
        agentLabel,
        sessionId,
        mode,
      );
      if (typeof response.submissionId !== "string" || !response.submissionId) {
        throw new Error("Sagent did not return a submissionId");
      }
      this.store.dispatch({
        type: "submission.started",
        id: response.submissionId,
        text,
        agentLabel,
        mode: mode ?? "immediate",
      });
    } catch (error) {
      this.store.dispatch({ type: "request.failed", message: errorMessage(error) });
      return;
    }
    await this.refreshTeam(sessionId).catch((error) => {
      this.store.dispatch({ type: "request.failed", message: errorMessage(error) });
    });
    await this.sessionTreeProvider.refresh().catch(() => undefined);
  }

  public async refreshSessions(): Promise<void> {
    if (!this.client.isRunning()) {
      await this.start(true);
      return;
    }
    await this.loadSessionsForTree().catch(() => undefined);
  }

  private async selectAgent(label: string): Promise<void> {
    if (!this.supportsCapability("agentSessions")) {
      return;
    }
    const state = this.store.getState();
    const sessionId = this.selectedSessionId;
    if (
      !sessionId
      || label === state.selectedAgentLabel
      || !state.teamAgents.some((agent) => agent.label === label)
    ) {
      return;
    }
    const request = ++this.agentSelectionRequest;
    try {
      const session = await this.client.getAgentSession(label, sessionId);
      if (request !== this.agentSelectionRequest) {
        return;
      }
      const projection = projectNativeSession(session.nativeRecords, {
        agentLabel: session.label,
        active: session.agent?.runtime
          ? session.agent.runtime.busy
          : session.agent?.running ?? false,
      });
      this.store.dispatch({
        type: "agent.session.opened",
        label: session.label,
        path: session.path,
        turns: projection.turns,
      });
      if (session.agent?.runtime) {
        this.store.dispatch({
          type: "runtime.activity.updated",
          state: applyRuntimeSnapshot(
            this.store.getState().runtimeActivity,
            session.agent.runtime,
          ),
        });
      }
      this.updateChangeReview(projection.fileChanges, session.label, sessionId);
      await this.refreshCommands(session.label, sessionId);
      await this.refreshModelSettings(session.label, sessionId);
    } catch (error) {
      if (request === this.agentSelectionRequest) {
        this.store.dispatch({
          type: "request.failed",
          message: "Could not load agent " + label + ": " + errorMessage(error),
        });
      }
    }
  }

  private async refreshTeam(sessionId = this.selectedSessionId): Promise<void> {
    if (!sessionId || !this.supportsCapability("team")) {
      return;
    }
    const existing = this.teamRefreshPromises.get(sessionId);
    if (existing) {
      await existing;
      return;
    }
    const store = this.storeFor(sessionId);
    const promise = this.client
      .getTeam(sessionId)
      .then((team) => {
        store.dispatch({ type: "team.updated", team });
        const state = store.getState();
        const selectedAgent = team.agents.find(
          (agent) => agent.label === state.selectedAgentLabel,
        );
        const activity = setTeamDiagnostics(state.runtimeActivity, team.agents);
        store.dispatch({
          type: "runtime.activity.updated",
          state: selectedAgent?.runtime
            ? applyRuntimeSnapshot(activity, selectedAgent.runtime)
            : activity,
        });
      })
      .catch(() => undefined)
      .finally(() => {
        this.teamRefreshPromises.delete(sessionId);
      });
    this.teamRefreshPromises.set(sessionId, promise);
    await promise;
  }

  private async refreshCommands(
    agentLabel = this.store.getState().selectedAgentLabel,
    sessionId = this.selectedSessionId,
  ): Promise<void> {
    if (!this.client.isRunning() || !sessionId || !this.supportsCapability("commands")) {
      return;
    }
    const store = this.storeFor(sessionId);
    try {
      const commandList = await this.client.getCommands(agentLabel, sessionId);
      store.dispatch({ type: "commands.updated", descriptors: commandList.commands });
    } catch (error) {
      store.dispatch({ type: "request.failed", message: errorMessage(error) });
    }
  }

  private async executeCommand(line: string): Promise<void> {
    const sessionId = this.selectedSessionId;
    if (
      !sessionId
      || !line.trim()
      || this.store.getState().connection === "disconnected"
      || !this.supportsCapability("commands")
    ) {
      return;
    }
    try {
      await this.client.executeCommand(
        this.store.getState().selectedAgentLabel,
        line,
        sessionId,
      );
      await this.refreshTeam(sessionId);
      await this.refreshCommands(this.store.getState().selectedAgentLabel, sessionId);
    } catch (error) {
      this.store.dispatch({ type: "request.failed", message: errorMessage(error) });
    }
  }

  public async refreshTeamForView(): Promise<void> {
    if (!this.client.isRunning()) {
      await this.start(true);
      return;
    }
    await this.refreshTeam();
  }

  private async cancel(): Promise<void> {
    const connection = this.store.getState().connection;
    const sessionId = this.selectedSessionId;
    if (!sessionId || (connection !== "working" && connection !== "cancelling")) {
      return;
    }
    this.store.dispatch({ type: "turn.cancelling" });
    try {
      await this.client.cancelTurn(
        this.store.getState().selectedAgentLabel,
        sessionId,
      );
    } catch (error) {
      this.store.dispatch({ type: "request.failed", message: errorMessage(error) });
    }
  }

  private handleSagentEvent(event: SagentEvent): void {
    const sessionId = event.sessionId ?? this.selectedSessionId;
    const store = this.storeFor(sessionId);
    const roundKey = `${sessionId ?? "unbound"}\u0000${agentLabel(event) ?? store.getState().selectedAgentLabel}`;
    if (event.type === "runtime.event" && event.eventType === "ModelCallStarted") {
      this.modelRoundIds.set(
        roundKey,
        `response-${event.sequence ?? this.nextModelRoundId++}`,
      );
    }
    const responseId = this.modelRoundIds.get(roundKey);
    const actions = event.type === "runtime.event"
      ? nativeRuntimeActions(event, responseId)
      : [toConversationAction(event)].filter((action): action is ConversationAction => action !== undefined);
    for (const action of actions) {
      store.dispatch(action);
      if (action.type === "tool.completed" && action.path) {
        this.registerLiveChangeTarget(action, sessionId);
      }
    }
    const runtimeEvent = event.type === "runtime.event"
      ? nativeRuntimeActivityEvent(event, responseId)
      : undefined;
    if (
      runtimeEvent
      && (
        agentLabel(event) === undefined
        || agentLabel(event) === store.getState().selectedAgentLabel
      )
    ) {
      store.dispatch({
        type: "runtime.activity.updated",
        state: applyRuntimeActivityEvent(
          store.getState().runtimeActivity,
          runtimeEvent,
        ),
      });
    }
    if (
      event.type === "runtime.event"
      && ["AgentIdle", "ModelCallSuspended", "CompactComplete", "CompactFailed"].includes(
        String(event.eventType),
      )
    ) {
      void this.refreshTeam(sessionId);
    }
    if (event.type === "runtime.event" && event.eventType === "AgentIdle") {
      void this.refreshModelSettings(store.getState().selectedAgentLabel, sessionId);
    }
    if (
      event.type === "runtime.event"
      && ["ModelResponseComplete", "ModelResponseCancelled", "ModelResponseError"].includes(
        String(event.eventType),
      )
    ) {
      this.modelRoundIds.delete(roundKey);
    }
    if (event.type === "usage.updated" && event.usage) {
      try {
        const usage = parseProviderUsage(event.usage as Record<string, unknown>);
        const current = store.getState().modelSettings;
        if (current) {
          store.dispatch({
            type: "model.settings.updated",
            snapshot: { ...current, usage },
          });
        }
      } catch {
        void this.refreshModelSettings(store.getState().selectedAgentLabel, sessionId);
      }
    }
  }

  private post(message: Record<string, unknown>): void {
    for (const view of this.views) {
      void view.webview.postMessage(message);
    }
  }

  private async openDiff(filePath: string): Promise<void> {
    await this.changeReviewService.openFile(filePath);
  }

  private async openFile(filePath: string): Promise<void> {
    await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(filePath));
  }

  private async openChange(changeId: string): Promise<void> {
    const target = this.changeReviewTargets.get(changeId);
    if (target) {
      await this.changeReviewService.open(target);
    }
  }

  private async previewChange(changeId: string): Promise<void> {
    const target = this.changeReviewTargets.get(changeId);
    if (!target) {
      return;
    }
    const preview = await this.changeReviewService.createPreview(target);
    this.post({ type: "change-preview", preview });
  }

  private async loadSessionsForTree(): Promise<import("../../../shared/protocols/sagentProtocol").SagentSessionList> {
    try {
      const nativeListing = this.sessionTreeProvider.withDisplayTitles(
        await this.client.listSessions(),
      );
      const listing = {
        ...nativeListing,
        activePath: this.store.getState().sessionPath,
      };
      this.store.dispatch({ type: "sessions.updated", listing });
      return listing;
    } catch (error) {
      this.store.dispatch({ type: "sessions.failed", message: errorMessage(error) });
      throw error;
    }
  }

  private updateChangeReview(
    actions: readonly Extract<ConversationAction, { type: "tool.completed" }>[],
    agentLabel: string,
    sessionId = this.selectedSessionId,
  ): void {
    this.changeReviewTargets = new Map();
    const targets = actions.flatMap((action) => {
      const target = this.changeReviewTarget(action, sessionId);
      if (!target) {
        return [];
      }
      this.changeReviewTargets.set(target.recordId, target);
      return [toChangeReviewPresentationTarget(target, agentLabel)];
    });
    if (sessionId) {
      this.sessionChangeReviewTargets.set(sessionId, this.changeReviewTargets);
    }
    const store = this.storeFor(sessionId);
    store.dispatch({ type: "changes.updated", targets });
    store.dispatch({
      type: "runtime.activity.updated",
      state: setChangeReviewTargets(store.getState().runtimeActivity, targets),
    });
  }

  /**
   * Register the same stable tool-call identity used by native-record replay so
   * the chat change list can request a preview immediately after a live write.
   */
  private registerLiveChangeTarget(
    action: Extract<ConversationAction, { type: "tool.completed" }>,
    sessionId = this.selectedSessionId,
  ): void {
    const store = this.storeFor(sessionId);
    const targets = sessionId
      ? (this.sessionChangeReviewTargets.get(sessionId) ?? new Map<string, SagentChangeReviewTarget>())
      : this.changeReviewTargets;
    const target = this.changeReviewTarget(action, sessionId);
    if (!target) {
      return;
    }
    targets.set(target.recordId, target);
    if (sessionId) {
      this.sessionChangeReviewTargets.set(sessionId, targets);
    }
    const presentationTargets = [...targets.values()].map((candidate) =>
      toChangeReviewPresentationTarget(
        candidate,
        store.getState().selectedAgentLabel,
      ),
    );
    store.dispatch({ type: "changes.updated", targets: presentationTargets });
  }

  private changeReviewTarget(
    action: Extract<ConversationAction, { type: "tool.completed" }>,
    sessionId = this.selectedSessionId,
  ): SagentChangeReviewTarget | undefined {
    if (!action.path || !action.fileChange || action.state !== "completed") {
      return undefined;
    }
    const store = this.storeFor(sessionId);
    const turn = store.getState().turns.find((candidate) =>
      toolsFromTurnItems(candidate.items).some((tool) => tool.callId === action.callId),
    );
    const tool = turn
      ? toolsFromTurnItems(turn.items).find((candidate) => candidate.callId === action.callId)
      : undefined;
    if (!turn || !tool || (tool.name !== "Edit" && tool.name !== "Write")) {
      return undefined;
    }
    return {
      filePath: action.path,
      uri: vscode.Uri.file(action.path),
      toolName: tool.name,
      turnId: turn.id,
      recordId: `tool-${action.callId}`,
      fileChange: action.fileChange,
    };
  }

  private async refreshModelSettings(
    agentLabel = this.store.getState().selectedAgentLabel,
    sessionId = this.selectedSessionId,
  ): Promise<void> {
    if (!this.client.isRunning() || !sessionId || !this.supportsCapability("modelSettings")) {
      return;
    }
    const snapshot = await this.client.getModelSettings(agentLabel, sessionId);
    this.storeFor(sessionId).dispatch({ type: "model.settings.updated", snapshot });
  }

  private async applyModelSettings(
    scope: ModelSettingsScope,
    action: ModelSettingsAction,
  ): Promise<void> {
    const sessionId = this.selectedSessionId;
    if (!sessionId || !this.supportsCapability("modelSettings")) {
      return;
    }
    const store = this.storeFor(sessionId);
    try {
      if (action.type === "refresh") {
        const label = store.getState().selectedAgentLabel;
        const [snapshot, usage] = await Promise.all([
          this.client.getModelSettings(label, sessionId),
          this.client.getProviderUsage(label, sessionId).catch(() => null),
        ]);
        store.dispatch({
          type: "model.settings.updated",
          snapshot: usage ? { ...snapshot, usage } : snapshot,
        });
        return;
      }
      const snapshot = await this.client.setModelSettings(
        store.getState().selectedAgentLabel,
        scope,
        action,
        sessionId,
      );
      store.dispatch({ type: "model.settings.updated", snapshot });
      await this.refreshTeam(sessionId);
    } catch (error) {
      store.dispatch({ type: "request.failed", message: errorMessage(error) });
    }
  }

  private supportsCapability(name: string): boolean {
    return this.daemonCapabilities[name] === true;
  }
}

function toConversationAction(event: SagentEvent): ConversationAction | undefined {
  switch (event.type) {
    case "command.output":
      return {
        type: "command.output",
        output: {
          id: `command-${nextCommandOutputId++}`,
          agentLabel: agentLabel(event) ?? "Agent",
          text: stringValue(event.text),
          tone: commandOutputTone(event.tone),
          ...(typeof event.command === "string" && event.command
            ? { command: event.command }
            : {}),
        },
      };
    case "connection.error":
      return { type: "connection.error", message: stringValue(event.message) };
    default:
      return undefined;
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function commandOutputTone(value: unknown): "line" | "note" | "error" {
  return value === "line" || value === "error" ? value : "note";
}

function agentLabel(event: SagentEvent): string | undefined {
  return typeof event.agentLabel === "string" ? event.agentLabel : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function discoverRekursivSkillCandidates(
  cwd: string,
  extensionPath?: string,
): SagentRekursivSkillCandidate[] {
  const roots = new Set<string>();
  const seenIds = new Set<string>();
  const discoveredCandidates: SagentRekursivSkillCandidate[] = [];
  const candidateDefinitions = [
    {
      id: "trackinizer",
      label: "Trackinizer / Trax",
      description: "Durable work, evidence, sessions, issues, and experiments.",
      relativePaths: [
        ["trackinizer", "trackinizer", "trax", "docs", "skills"],
        ["trackinizer", "trax", "docs", "skills"],
      ],
    },
    {
      id: "priml",
      label: "Priml",
      description: "Reusable experiments and evaluations.",
      relativePaths: [["priml", "docs"]],
    },
    {
      id: "configgle",
      label: "Configgle",
      description: "Reproducible experiment configuration.",
      relativePaths: [["configgle", "docs"]],
    },
  ];
  const searchRoots: string[] = [];
  if (process.env.REKURSIV_HOME) {
    searchRoots.push(resolve(process.env.REKURSIV_HOME));
  }
  if (cwd) {
    let current = resolve(cwd);
    while (true) {
      searchRoots.push(current);
      const parent = dirname(current);
      if (parent === current) {
        break;
      }
      current = parent;
    }
  }
  for (const root of searchRoots) {
    for (const definition of candidateDefinitions) {
      if (seenIds.has(definition.id)) {
        continue;
      }
      for (const relativePath of definition.relativePaths) {
        const path = join(root, ...relativePath);
        if (!existsSync(path)) {
          continue;
        }
        const normalized = resolve(path);
        if (roots.has(normalized)) {
          continue;
        }
        roots.add(normalized);
        seenIds.add(definition.id);
        discoveredCandidates.push({
          id: definition.id,
          label: definition.label,
          description: definition.description,
          path: normalized,
        });
        break;
      }
    }
  }
  if (extensionPath) {
    const bundledRoot = join(extensionPath, "resources", "rekursiv-skills");
    for (const definition of candidateDefinitions) {
      if (seenIds.has(definition.id)) {
        continue;
      }
      const path = resolve(join(bundledRoot, definition.id));
      if (!existsSync(path)) {
        continue;
      }
      roots.add(path);
      seenIds.add(definition.id);
      discoveredCandidates.push({
        id: definition.id,
        label: definition.label,
        description: definition.description,
        path,
      });
    }
  }
  if (!seenIds.has("wesearch")) {
    discoveredCandidates.push({
      id: "wesearch",
      label: "Wesearch",
      description: "Web and paper research through Sagent's native tools.",
      path: "",
    });
  }
  return discoveredCandidates;
}

function isMessage(value: unknown): value is {
  type: string;
  text?: unknown;
  mode?: unknown;
  line?: unknown;
  id?: unknown;
  path?: unknown;
  skills?: unknown;
  label?: unknown;
  changeId?: unknown;
  scope?: unknown;
  action?: unknown;
} {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

function isModelSettingsScope(value: unknown): value is ModelSettingsScope {
  return value === "current-agent" || value === "new-session-default";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isModelSettingsAction(value: unknown): value is ModelSettingsAction {
  if (!isRecord(value) || typeof value.type !== "string") {
    return false;
  }
  switch (value.type) {
    case "refresh":
      return true;
    case "select-scope":
      return isModelSettingsScope(value.scope);
    case "select-acp-server":
      return isModelSettingsScope(value.scope) && typeof value.server === "string";
    case "configure-custom-provider":
      return (
        isModelSettingsScope(value.scope)
        && typeof value.baseUrl === "string"
        && (value.apiKey === undefined || typeof value.apiKey === "string")
        && (value.model === undefined || typeof value.model === "string")
      );
    case "select-provider":
    case "select-account":
    case "select-model":
      return isModelSettingsScope(value.scope) && typeof value[value.type === "select-provider"
        ? "provider"
        : value.type === "select-account" ? "account" : "model"] === "string";
    case "set-setting":
      return isModelSettingsScope(value.scope)
        && typeof value.name === "string"
        && [
          "context",
          "thinking.effort",
          "thinking.budget",
          "thinking.output",
          "service_tier",
          "cache_ttl_sec",
          "manage_context_server_side",
        ].includes(value.name)
        && (typeof value.value === "string"
          || typeof value.value === "number"
          || typeof value.value === "boolean");
    default:
      return false;
  }
}
