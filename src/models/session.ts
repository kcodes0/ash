import type { ApprovalLogEntry, PolicyDecision } from "./policy.js";
import type { WorkspaceDefinition } from "./workspace.js";
import type {
  SessionActorRef,
  SessionConcurrencyInspection,
  SessionConcurrencyState,
  SessionContentionRecord,
  SessionLeaseRecord,
} from "../concurrency/types.js";

export type SessionStatus = "active" | "paused" | "closed";
export type SessionAttachmentStatus = "active" | "detached" | "expired";
export type SessionLeaseStatus = "active" | "released" | "expired";
export type SessionLineageKind =
  | "session.created"
  | "session.resumed"
  | "session.paused"
  | "session.closed"
  | "agent.attached"
  | "agent.detached"
  | "artifact.generated"
  | "concurrency.lease.acquired"
  | "concurrency.lease.released"
  | "concurrency.contention"
  | "note";

export interface AttachedAgentSession {
  agentId: string;
  adapterId: string;
  displayName: string;
  attachedAt: string;
  lastSeenAt?: string;
  capabilitiesProfile?: string;
}

export type WorkspaceSnapshot = WorkspaceDefinition & {
  capturedAt: string;
  policyFingerprint?: string;
};

export interface SessionStateRecord {
  status: SessionStatus;
  revision: number;
  startedAt: string;
  updatedAt: string;
  resumedFromSessionId?: string;
  pausedAt?: string;
  closedAt?: string;
  activeAttachmentIds: string[];
  concurrency?: SessionConcurrencyState;
  summary?: SessionSummary;
}

export interface AgentAttachmentRecord {
  attachmentId: string;
  sessionId: string;
  workspaceId: string;
  agentId: string;
  adapterId: string;
  displayName: string;
  status: SessionAttachmentStatus;
  attachedAt: string;
  detachedAt?: string;
  lastSeenAt?: string;
  leaseId: string;
  leaseStatus: SessionLeaseStatus;
  leaseIssuedAt: string;
  leaseExpiresAt?: string;
  resumedFromAttachmentId?: string;
  capabilitiesProfile?: string;
  policyProfile?: string;
  generatedRoot?: string;
  generatedAt?: string;
  warnings?: string[];
}

export interface SessionLineageEvent {
  eventId: string;
  sessionId: string;
  workspaceId: string;
  kind: SessionLineageKind;
  at: string;
  actor: SessionActorRef;
  message: string;
  data?: Record<string, unknown>;
}

export interface SessionSummary {
  attachmentCount: number;
  activeAttachmentCount: number;
  lineageEventCount: number;
  contentionCount: number;
  lastActivityAt: string;
}

export interface SessionInspection {
  workspace: WorkspaceSnapshot;
  session: SessionStateRecord;
  attachments: AgentAttachmentRecord[];
  activeAttachments: AgentAttachmentRecord[];
  lineage: SessionLineageEvent[];
  concurrency: SessionConcurrencyInspection;
  contentions: SessionContentionRecord[];
  leases: SessionLeaseRecord[];
  approvals: ApprovalLogEntry[];
  generatedArtifacts: Record<string, { root: string; files: string[] }>;
  summary: SessionSummary;
  paths: {
    sessionJson: string;
    workspaceJson: string;
    attachmentsJson: string;
    concurrencyJson: string;
    leasesJsonl: string;
    contentionsJsonl: string;
    lineageJsonl: string;
    approvalsJsonl: string;
    operationsJsonl: string;
    kvJson: string;
    checkpointsDir: string;
    generatedDir: string;
  };
}

export interface SessionLifecycleEntry {
  sessionId: string;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionCreateOptions {
  sessionId?: string;
  createdAt?: string;
  resumedFromSessionId?: string;
}

export interface SessionAttachInput {
  agentId: string;
  adapterId: string;
  displayName: string;
  attachedAt?: string;
  leaseExpiresAt?: string;
  capabilitiesProfile?: string;
  policyProfile?: string;
  resumedFromAttachmentId?: string;
  generatedRoot?: string;
  warnings?: string[];
}

export interface SessionDetachInput {
  attachmentId: string;
  detachedAt?: string;
  reason?: string;
}

export interface SessionRecord {
  id: string;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
  status: SessionStatus;
  attachedAgents: AttachedAgentSession[];
  workspace?: WorkspaceSnapshot;
  session?: SessionStateRecord;
  attachments?: AgentAttachmentRecord[];
  lineage?: SessionLineageEvent[];
  concurrency?: SessionConcurrencyState;
}

export interface ApprovalRecord {
  id: string;
  sessionId: string;
  agentId: string;
  operationId: string;
  requestedAt: string;
  decidedAt?: string;
  decision?: PolicyDecision;
  reason?: string;
}

export interface OperationLogRecord {
  id: string;
  sessionId: string;
  workspaceId: string;
  agentId: string;
  attachmentId?: string;
  operationId: string;
  invokedAt: string;
  completedAt: string;
  simulated: boolean;
  success: boolean;
  audit: Record<string, string | number | boolean>;
}

export interface SessionCheckpoint {
  id: string;
  sessionId: string;
  createdAt: string;
  label: string;
  summary: string;
  references?: string[];
}
