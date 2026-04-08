import type { ApprovalBrokerMode } from "./policy.js";
import type { PolicySet } from "./policy.js";
import type { IsolationModeId } from "../isolation/types.js";

export interface SkillReference {
  id: string;
  description: string;
  path: string;
  lazy: boolean;
}

export interface ServiceProxyDefinition {
  id: string;
  baseUrl: string;
  authRef?: string;
  allowedMethods: string[];
}

export interface WorkspaceAgentDefinition {
  id: string;
  adapter: string;
  displayName: string;
  policyProfile?: string;
  env?: Record<string, string>;
}

export interface WorkspaceApprovalSettings {
  mode: ApprovalBrokerMode;
  fallbackMode?: Exclude<ApprovalBrokerMode, "recorded-override">;
  operatorLabel?: string;
}

export interface WorkspaceIsolationSettings {
  mode: IsolationModeId;
  allowedEnvKeys?: string[];
  allowShell?: boolean;
  shellExecutable?: string;
}

export interface WorkspaceExtensionRef {
  id: string;
  path: string;
  enabled: boolean;
}

export interface WorkspaceDefinition {
  id: string;
  name: string;
  root: string;
  stateRoot: string;
  policy: PolicySet;
  approval?: WorkspaceApprovalSettings;
  isolation?: WorkspaceIsolationSettings;
  skills: SkillReference[];
  services: ServiceProxyDefinition[];
  agents: WorkspaceAgentDefinition[];
  extensions: WorkspaceExtensionRef[];
  environment?: Record<string, string>;
}
