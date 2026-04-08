import type { DestructivenessClass } from "./operation.js";

export type PolicyDecision = "allow" | "deny" | "require_approval";

export type ApprovalRuleEffect = "allow" | "deny" | "require_approval";

export type ApprovalBrokerMode =
  | "auto-approve"
  | "auto-deny"
  | "interactive-terminal"
  | "recorded-override";

export type ApprovalVerdict = "approved" | "denied";

export interface ApprovalRule {
  id: string;
  description: string;
  effect: ApprovalRuleEffect;
  operationPatterns?: string[];
  capabilityPatterns?: string[];
  destructiveness?: DestructivenessClass[];
  workspaceIds?: string[];
  agentIds?: string[];
  requestFingerprintPatterns?: string[];
  priority?: number;
}

export interface AgentApprovalOverride {
  agentId: string;
  rules: ApprovalRule[];
}

export interface ApprovalPolicySet {
  defaults: ApprovalRule[];
  agentOverrides?: AgentApprovalOverride[];
}

export interface ApprovalRequest {
  requestId: string;
  workspaceId: string;
  sessionId: string;
  agentId: string;
  operationId: string;
  operationDescription: string;
  capabilityClass: string;
  requiredCapabilities: string[];
  destructiveness: DestructivenessClass;
  inputSummary: string;
  timestamp: string;
  fingerprint: string;
  dryRunSupported: boolean;
}

export interface ApprovalDecision {
  requestId: string;
  requestFingerprint: string;
  mode: ApprovalBrokerMode;
  verdict: ApprovalVerdict;
  decidedAt: string;
  decidedBy: string;
  source: "policy" | "recorded" | "automatic" | "interactive";
  reason: string;
}

export interface ApprovalLogEntry {
  kind: "request" | "decision";
  request: ApprovalRequest;
  decision?: ApprovalDecision;
  recordedAt: string;
}

export interface AgentPolicyOverride {
  agentId: string;
  rules: PolicyRule[];
}

export interface PolicyRule {
  id: string;
  description: string;
  effect: PolicyDecision;
  operationPatterns?: string[];
  capabilityPatterns?: string[];
  pathPatterns?: string[];
  domainPatterns?: string[];
  httpMethods?: string[];
  agentIds?: string[];
  priority?: number;
}

export interface PolicySet {
  defaults: PolicyRule[];
  agentOverrides?: AgentPolicyOverride[];
  approval?: ApprovalPolicySet;
}

export interface PolicyEvaluation {
  decision: PolicyDecision;
  matchedRuleIds: string[];
  reason: string;
}
