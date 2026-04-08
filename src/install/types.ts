import type { ApprovalBrokerMode } from "../models/policy.js";
import type { IsolationModeId } from "../isolation/types.js";

export type SupportedPlatform = "macos" | "linux";
export type SupportedArch = "x64" | "arm64";
export type DetectedShell = "zsh" | "bash" | "fish" | "sh" | "unknown";
export type WorkspaceStateMode = "per-project";
export type PathMutationMode = "auto" | "yes" | "no";

export interface InstallPaths {
  homeDir: string;
  platform: SupportedPlatform;
  arch: SupportedArch;
  shell: DetectedShell;
  configRoot: string;
  configFile: string;
  dataRoot: string;
  cacheRoot: string;
  installRoot: string;
  receiptRoot: string;
  binDir: string;
  currentBinPath: string;
  shellRcFile?: string;
  completionDir: string;
  currentPathHasBinDir: boolean;
}

export interface AshInstallConfig {
  version: 1;
  createdAt: string;
  updatedAt: string;
  directories: {
    configRoot: string;
    dataRoot: string;
    cacheRoot: string;
    installRoot: string;
    binDir: string;
    completionDir: string;
  };
  defaults: {
    approvalMode: ApprovalBrokerMode;
    isolationMode: IsolationModeId;
    workspaceStateMode: WorkspaceStateMode;
    workspaceStateDirName: string;
    installCompletions: boolean;
    detectedShell: DetectedShell;
  };
}

export interface InitDefaults {
  approvalMode: ApprovalBrokerMode;
  isolationMode: IsolationModeId;
  workspaceStateMode: WorkspaceStateMode;
  workspaceStateDirName: string;
  installCompletions: boolean;
}

export interface InitOptions {
  yes?: boolean;
  force?: boolean;
  configRoot?: string;
  dataRoot?: string;
  cacheRoot?: string;
  binDir?: string;
  shell?: DetectedShell;
  approvalMode?: ApprovalBrokerMode;
  isolationMode?: IsolationModeId;
  workspaceStateDirName?: string;
  installCompletions?: boolean;
}

export interface PathAdvice {
  shell: DetectedShell;
  targetFile?: string;
  snippet: string;
  alreadyPresent: boolean;
}

export interface DoctorReport {
  install: {
    platform: SupportedPlatform;
    arch: SupportedArch;
    shell: DetectedShell;
    configFile: string;
    dataRoot: string;
    installRoot: string;
    binDir: string;
    currentBinPath: string;
    completionDir: string;
  };
  config: {
    exists: boolean;
    path: string;
    workspaceStateDirName?: string;
    approvalMode?: ApprovalBrokerMode;
    isolationMode?: IsolationModeId;
  };
  path: {
    currentPathHasBinDir: boolean;
    shellRcFile?: string;
    snippet: string;
    alreadyPresent: boolean;
  };
  completion: {
    shell: DetectedShell;
    path: string;
    exists: boolean;
  };
}

export interface InitResult {
  status: "created" | "updated" | "unchanged";
  config: AshInstallConfig;
  configFile: string;
  createdPaths: string[];
  completionInstalled?: string;
  pathAdvice: PathAdvice;
}
