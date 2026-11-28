import * as vscode from "vscode";

export const DEFAULT_TRACKINIZER_URL = "http://127.0.0.1:8765";

export type SagentRekursivConfiguration = {
  mode: "standard" | "rekursiv";
  skillDirectories: string[];
  selectedSkills: string[];
  trackinizerUrl: string;
};

/** Read the Rekursiv-related settings shared by the client and sidebar. */
export function readSagentRekursivConfiguration(): SagentRekursivConfiguration {
  const configuration = vscode.workspace.getConfiguration("sagent");
  const mode = configuration.get<string>("mode", "standard") === "rekursiv"
    ? "rekursiv"
    : "standard";
  const skillDirectories = configuration.get<unknown[]>("rekursivSkillDirectories", [])
    .filter((value): value is string => typeof value === "string" && value.length > 0);
  const selectedSkills = configuration.get<unknown[]>("rekursivSkills", [])
    .filter((value): value is string => typeof value === "string" && value.length > 0);
  const trackinizerUrl = configuration.get<string>("trackinizerUrl", "")
    || DEFAULT_TRACKINIZER_URL;
  return { mode, skillDirectories, selectedSkills, trackinizerUrl };
}
