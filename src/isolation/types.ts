export type IsolationModeId = "permissive" | "workspace-only-local";

export type IsolationDecision = "allow" | "deny";

export interface IsolationGuarantee {
  id: string;
  description: string;
}

export interface IsolationLimitation {
  id: string;
  description: string;
}

export interface IsolationEnvironmentPolicy {
  baseKeys: string[];
  forwardedKeys: string[];
  blockedKeys: string[];
  injectedKeys: string[];
  inheritedParentEnvironment: boolean;
}

export interface IsolationShellPolicy {
  allowed: boolean;
  reason: string;
  executable?: string;
}

export interface IsolationCwdPolicy {
  requested: string;
  effective: string;
  confinedToWorkspace: boolean;
}

export interface IsolationExplanation {
  modeId: IsolationModeId;
  backendId: string;
  decision: IsolationDecision;
  reason: string;
  requested: {
    workspaceRoot: string;
    cwd?: string;
    command: string;
    args: string[];
    shellExecutable?: string;
    sessionId?: string;
    agentId?: string;
  };
  effective: {
    cwd: IsolationCwdPolicy;
    environment: Record<string, string>;
    environmentPolicy: IsolationEnvironmentPolicy;
    shell: IsolationShellPolicy;
  };
  guarantees: IsolationGuarantee[];
  limitations: IsolationLimitation[];
  enforced: {
    cwdConfinement: boolean;
    envNarrowing: boolean;
    shellGate: boolean;
  };
}

export interface IsolationProcessSpec {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  shell: boolean;
}

export interface IsolationRequest {
  workspaceRoot: string;
  cwd?: string;
  command: string;
  args?: string[];
  shellExecutable?: string;
  baseEnvironment: Record<string, string>;
  allowedEnvKeys?: string[];
  sessionId?: string;
  agentId?: string;
}

export interface IsolationBackend {
  readonly id: string;
  readonly modeId: IsolationModeId;
  describe(): {
    id: string;
    modeId: IsolationModeId;
    guarantees: IsolationGuarantee[];
    limitations: IsolationLimitation[];
  };
  plan(request: IsolationRequest): IsolationExplanation;
  prepareProcess(request: IsolationRequest): IsolationProcessSpec;
}

export interface WorkspaceOnlyLocalIsolationOptions {
  allowedEnvKeys?: string[];
  allowShell?: boolean;
  shellExecutable?: string;
}
