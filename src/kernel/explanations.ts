import type { IsolationExplanation } from "../isolation/types.js";
import type { PolicyEvaluation, ApprovalBrokerMode } from "../models/policy.js";
import type { SessionAccessClass, SessionLeaseRecord } from "../concurrency/types.js";

export type InvocationDecision = "allow" | "deny" | "require_approval";

export interface InvocationPolicyExplanation {
  evaluation: PolicyEvaluation;
  requiredCapabilities: string[];
}

export interface InvocationApprovalExplanation {
  consulted: boolean;
  brokerMode?: ApprovalBrokerMode;
  reason: string;
}

export interface InvocationConcurrencyExplanation {
  mode: string;
  accessClass: SessionAccessClass;
  requiresWriteLease: boolean;
  activeWriterLease?: SessionLeaseRecord;
  allowed: boolean;
  reason: string;
}

export interface InvocationIsolationExplanation {
  applicable: boolean;
  plan?: IsolationExplanation;
  allowed: boolean;
  reason: string;
}

export interface InvocationExplanation {
  operationId: string;
  agentId: string;
  attachmentId?: string;
  finalDecision: InvocationDecision;
  policy: InvocationPolicyExplanation;
  approval: InvocationApprovalExplanation;
  concurrency: InvocationConcurrencyExplanation;
  isolation: InvocationIsolationExplanation;
  reasons: string[];
}
