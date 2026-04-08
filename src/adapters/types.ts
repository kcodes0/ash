export interface AdapterProjectionFile {
  path: string;
  content: string;
}

export type AdapterWarningSeverity = "info" | "warning" | "critical";

export type AdapterArtifactKind = "config" | "documentation" | "environment" | "metadata";

export interface ProjectedCapability {
  id: string;
  description: string;
  scope: string;
  access: "read" | "write" | "read-write" | "external" | "process";
  source: "workspace" | "service" | "policy" | "agent";
}

export interface AdapterProjectionArtifact {
  path: string;
  content: string;
  kind: AdapterArtifactKind;
  disposable: boolean;
  description: string;
}

export interface AdapterBootstrapInstruction {
  title: string;
  body: string;
}

export interface AdapterCompatibilityWarning {
  code: string;
  severity: AdapterWarningSeverity;
  message: string;
  remediation?: string;
}

export type AdapterProjectionFidelity = "projected" | "degraded" | "unsupported";

export type AdapterConceptKind =
  | "workspace"
  | "capability"
  | "service"
  | "skill"
  | "policy"
  | "session"
  | "bootstrap"
  | "environment"
  | "extension"
  | "artifact";

export interface AdapterConceptDiagnostic {
  id: string;
  label: string;
  kind: AdapterConceptKind;
  fidelity: AdapterProjectionFidelity;
  reason: string;
  target?: string;
}

export interface AdapterDiagnostics {
  summary: string;
  artifactCount: number;
  capabilityCount: number;
  warningCount: number;
  environmentKeys: string[];
  notes: string[];
  concepts: AdapterConceptDiagnostic[];
  projectedConceptCount: number;
  degradedConceptCount: number;
  unsupportedConceptCount: number;
}

export interface AdapterProjection {
  adapterId: string;
  workspaceId: string;
  agentId: string;
  capabilities: ProjectedCapability[];
  artifacts: AdapterProjectionArtifact[];
  bootstrap: AdapterBootstrapInstruction[];
  environment: Record<string, string>;
  warnings: AdapterCompatibilityWarning[];
  diagnostics: AdapterDiagnostics;
}

export interface AdapterWorkspaceView {
  id: string;
  name: string;
  root: string;
  stateRoot: string;
  skills: Array<{
    id: string;
    description: string;
    path: string;
    lazy: boolean;
  }>;
  services: Array<{
    id: string;
    baseUrl: string;
    authRef?: string;
    allowedMethods: string[];
  }>;
  agents: Array<{
    id: string;
    adapter: string;
    displayName: string;
    policyProfile?: string;
    env?: Record<string, string>;
  }>;
  extensions: Array<{
    id: string;
    path: string;
    enabled: boolean;
  }>;
}

export interface AdapterAgentView {
  id: string;
  adapter: string;
  displayName: string;
  policyProfile?: string;
  env?: Record<string, string>;
}

export interface AgentAdapter {
  id: string;
  description: string;
  describeProjection: (
    workspace: AdapterWorkspaceView,
    agent: AdapterAgentView,
  ) => Promise<AdapterProjection>;
  project: (
    workspace: AdapterWorkspaceView,
    agent: AdapterAgentView,
  ) => Promise<AdapterProjectionFile[]>;
}

export function isSafeArtifactPath(path: string): boolean {
  if (!path || path.startsWith("/") || path.startsWith("\\") || path.includes("..")) {
    return false;
  }

  return !path.split("/").some((segment) => segment === "");
}

export function flattenProjection(projection: AdapterProjection): AdapterProjectionFile[] {
  return projection.artifacts.map((artifact) => ({
    path: artifact.path,
    content: artifact.content,
  }));
}

export function validateProjectionArtifacts(artifacts: AdapterProjectionArtifact[]): void {
  for (const artifact of artifacts) {
    if (!isSafeArtifactPath(artifact.path)) {
      throw new Error(`Invalid projection artifact path: ${artifact.path}`);
    }
  }
}
