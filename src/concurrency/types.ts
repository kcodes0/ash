export type SessionConcurrencyMode = "single-writer-multi-reader";
export type SessionLeaseKind = "read" | "write";
export type SessionAccessClass = "read" | "write" | "process" | "external-mutate";
export type SessionLeaseScope = "session" | "workspace";

export interface SessionActorRef {
  kind: "system" | "agent";
  id: string;
  agentId?: string;
  attachmentId?: string;
}

export interface SessionLeaseRecord {
  leaseId: string;
  sessionId: string;
  workspaceId: string;
  kind: SessionLeaseKind;
  scope: SessionLeaseScope;
  status: "active" | "released" | "expired";
  holder: SessionActorRef;
  operationClass: SessionAccessClass;
  acquiredAt: string;
  releasedAt?: string;
  expiresAt?: string;
  reason?: string;
}

export interface SessionContentionRecord {
  contentionId: string;
  sessionId: string;
  workspaceId: string;
  at: string;
  requestedBy: SessionActorRef;
  requestedKind: SessionLeaseKind;
  requestedOperationClass: SessionAccessClass;
  reason: string;
  blockingLeaseIds: string[];
  blockingLeaseKinds: SessionLeaseKind[];
  resolution: "rejected";
  details?: Record<string, unknown>;
}

export interface SessionConcurrencyState {
  mode: SessionConcurrencyMode;
  revision: number;
  updatedAt: string;
  activeWriterLeaseId?: string;
  activeReaderLeaseIds: string[];
  contentionCount: number;
  lastContentionAt?: string;
}

export interface SessionConcurrencyInspection {
  state: SessionConcurrencyState;
  activeWriterLease?: SessionLeaseRecord;
  activeReaderLeases: SessionLeaseRecord[];
  leases: SessionLeaseRecord[];
  contentions: SessionContentionRecord[];
}

export interface SessionLeaseRequest {
  sessionId: string;
  workspaceId: string;
  holder: SessionActorRef;
  kind: SessionLeaseKind;
  operationClass: SessionAccessClass;
  reason: string;
  now: string;
  scope?: SessionLeaseScope;
  leaseId?: string;
  expiresAt?: string;
}

export interface LeaseGrant {
  granted: true;
  lease: SessionLeaseRecord;
}

export interface LeaseRejection {
  granted: false;
  contention: SessionContentionRecord;
}

export type LeaseRequestResult = LeaseGrant | LeaseRejection;

export function createConcurrencyState(now: string): SessionConcurrencyState {
  return {
    mode: "single-writer-multi-reader",
    revision: 1,
    updatedAt: now,
    activeReaderLeaseIds: [],
    contentionCount: 0,
  };
}

export function sameActor(left: SessionActorRef, right: SessionActorRef): boolean {
  return (
    left.kind === right.kind &&
    left.id === right.id &&
    left.agentId === right.agentId &&
    left.attachmentId === right.attachmentId
  );
}

export function activeWriterLease(leases: SessionLeaseRecord[]): SessionLeaseRecord | undefined {
  const latest = new Map<string, SessionLeaseRecord>();
  for (const lease of leases) {
    latest.set(lease.leaseId, lease);
  }

  return [...latest.values()].find((lease) => lease.kind === "write" && lease.status === "active");
}

export function activeReaderLeases(leases: SessionLeaseRecord[]): SessionLeaseRecord[] {
  const latest = new Map<string, SessionLeaseRecord>();
  for (const lease of leases) {
    latest.set(lease.leaseId, lease);
  }

  return [...latest.values()].filter((lease) => lease.kind === "read" && lease.status === "active");
}

export function isWriteClass(operationClass: SessionAccessClass): boolean {
  return operationClass === "write" || operationClass === "process" || operationClass === "external-mutate";
}

export function createLeaseRecord(request: SessionLeaseRequest): SessionLeaseRecord {
  return {
    leaseId: request.leaseId ?? `${request.kind}-${request.now}`,
    sessionId: request.sessionId,
    workspaceId: request.workspaceId,
    kind: request.kind,
    scope: request.scope ?? "session",
    status: "active",
    holder: request.holder,
    operationClass: request.operationClass,
    acquiredAt: request.now,
    ...(request.expiresAt ? { expiresAt: request.expiresAt } : {}),
    reason: request.reason,
  };
}

export function evaluateLeaseRequest(
  state: SessionConcurrencyState,
  leases: SessionLeaseRecord[],
  request: SessionLeaseRequest,
): LeaseRequestResult {
  const writer = activeWriterLease(leases);
  const readers = activeReaderLeases(leases);
  const writerConflicts = writer && !sameActor(writer.holder, request.holder) ? [writer] : [];
  const readerConflicts = isWriteClass(request.operationClass)
    ? readers.filter((lease) => !sameActor(lease.holder, request.holder))
    : [];
  const blocking = [...writerConflicts, ...readerConflicts];

  if (blocking.length > 0) {
    return {
      granted: false,
      contention: {
        contentionId: `${request.kind}-contention-${request.now}`,
        sessionId: request.sessionId,
        workspaceId: request.workspaceId,
        at: request.now,
        requestedBy: request.holder,
        requestedKind: request.kind,
        requestedOperationClass: request.operationClass,
        reason:
          request.kind === "write"
            ? "Write lease blocked by active lease state"
            : "Read lease blocked by active writer lease",
        blockingLeaseIds: blocking.map((lease) => lease.leaseId),
        blockingLeaseKinds: blocking.map((lease) => lease.kind),
        resolution: "rejected",
        details: {
          activeWriterLeaseId: state.activeWriterLeaseId ?? null,
          activeReaderLeaseIds: state.activeReaderLeaseIds,
        },
      },
    };
  }

  return {
    granted: true,
    lease: createLeaseRecord(request),
  };
}

export function applyLeaseGrant(
  state: SessionConcurrencyState,
  lease: SessionLeaseRecord,
  now: string,
): SessionConcurrencyState {
  return {
    ...state,
    revision: state.revision + 1,
    updatedAt: now,
    ...(lease.kind === "write"
      ? { activeWriterLeaseId: lease.leaseId }
      : { activeReaderLeaseIds: [...state.activeReaderLeaseIds, lease.leaseId] }),
  };
}

export function applyLeaseRelease(
  state: SessionConcurrencyState,
  lease: SessionLeaseRecord,
  now: string,
): SessionConcurrencyState {
  const next: SessionConcurrencyState = {
    ...state,
    revision: state.revision + 1,
    updatedAt: now,
    activeReaderLeaseIds:
      lease.kind === "read"
        ? state.activeReaderLeaseIds.filter((id) => id !== lease.leaseId)
        : state.activeReaderLeaseIds,
  };

  if (lease.kind === "write") {
    delete next.activeWriterLeaseId;
  }

  return next;
}
