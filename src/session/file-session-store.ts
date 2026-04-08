import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  applyLeaseRelease,
  createConcurrencyState,
  evaluateLeaseRequest,
  type SessionActorRef,
  type SessionConcurrencyInspection,
  type SessionConcurrencyState,
  type SessionContentionRecord,
  type SessionLeaseRecord,
  type SessionLeaseRequest,
  type SessionAccessClass,
  type SessionLeaseKind,
} from "../concurrency/types.js";
import type {
  AgentAttachmentRecord,
  AttachedAgentSession,
  ApprovalRecord,
  SessionAttachInput,
  SessionCreateOptions,
  SessionDetachInput,
  SessionInspection,
  SessionLineageEvent,
  SessionRecord,
  SessionStateRecord,
  SessionSummary,
  WorkspaceSnapshot,
  OperationLogRecord,
  SessionCheckpoint,
} from "../models/session.js";
import type { ApprovalLogEntry } from "../models/policy.js";
import type { WorkspaceDefinition } from "../models/workspace.js";

type SessionPaths = {
  root: string;
  workspaceJson: string;
  sessionJson: string;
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

type LegacySessionShape = SessionRecord & {
  session?: SessionStateRecord;
  attachments?: AgentAttachmentRecord[];
  lineage?: SessionLineageEvent[];
  workspace?: WorkspaceSnapshot;
  concurrency?: SessionConcurrencyState;
};

async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

async function readJsonIfExists<T>(path: string): Promise<T | undefined> {
  try {
    const raw = await readFile(path, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

async function readJson<T>(path: string): Promise<T> {
  const value = await readJsonIfExists<T>(path);

  if (value === undefined) {
    throw new Error(`Missing session file: ${path}`);
  }

  return value;
}

async function readJsonl<T>(path: string): Promise<T[]> {
  try {
    const raw = await readFile(path, "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

async function appendJsonl(path: string, value: unknown): Promise<void> {
  await ensureDir(dirname(path));
  await appendFile(path, `${JSON.stringify(value)}\n`, "utf8");
}

async function listFilesRecursive(root: string): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    const files: string[] = [];

    for (const entry of entries) {
      const path = join(root, entry.name);
      if (entry.isDirectory()) {
        const nested = await listFilesRecursive(path);
        files.push(...nested.map((item) => join(entry.name, item)));
      } else if (entry.isFile()) {
        files.push(entry.name);
      }
    }

    return files;
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

async function atomicWriteJson(path: string, value: unknown): Promise<void> {
  const tempPath = `${path}.tmp-${randomUUID()}`;
  await ensureDir(dirname(path));
  await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(tempPath, path);
}

function createWorkspaceSnapshot(workspace: WorkspaceDefinition, capturedAt: string): WorkspaceSnapshot {
  return {
    ...workspace,
    capturedAt,
    policyFingerprint: createHash("sha256").update(JSON.stringify(workspace.policy)).digest("hex"),
  };
}

function createSessionSummary(
  session: SessionStateRecord,
  attachments: AgentAttachmentRecord[],
  lineage: SessionLineageEvent[],
  contentions: SessionContentionRecord[] = [],
): SessionSummary {
  const lastAttachmentActivity = attachments.reduce((latest, attachment) => {
    const stamps = [attachment.attachedAt, attachment.detachedAt, attachment.lastSeenAt, attachment.generatedAt].filter(
      Boolean,
    ) as string[];

    for (const stamp of stamps) {
      if (!latest || stamp > latest) {
        latest = stamp;
      }
    }

    return latest;
  }, session.updatedAt);

  const lastLineage = lineage.reduce((latest, event) => (event.at > latest ? event.at : latest), session.updatedAt);
  const lastActivityAt = [session.updatedAt, lastAttachmentActivity, lastLineage].sort().at(-1) ?? session.updatedAt;

  return {
    attachmentCount: attachments.length,
    activeAttachmentCount: attachments.filter((attachment) => attachment.status === "active").length,
    lineageEventCount: lineage.length,
    contentionCount: contentions.length,
    lastActivityAt,
  };
}

function toActiveAttachedAgents(attachments: AgentAttachmentRecord[]): AttachedAgentSession[] {
  return attachments
    .filter((attachment) => attachment.status === "active")
    .map((attachment) => ({
      agentId: attachment.agentId,
      adapterId: attachment.adapterId,
      displayName: attachment.displayName,
      attachedAt: attachment.attachedAt,
      ...(attachment.lastSeenAt ? { lastSeenAt: attachment.lastSeenAt } : {}),
      ...(attachment.capabilitiesProfile ? { capabilitiesProfile: attachment.capabilitiesProfile } : {}),
    }));
}

function defaultActor(): SessionActorRef {
  return {
    kind: "system",
    id: "ash",
  };
}

function defaultConcurrencyState(now: string): SessionConcurrencyState {
  return createConcurrencyState(now);
}

function normalizeConcurrencyState(
  state: SessionConcurrencyState | undefined,
  now: string,
): SessionConcurrencyState {
  return state ?? defaultConcurrencyState(now);
}

function isLeaseActive(lease: SessionLeaseRecord): boolean {
  return lease.status === "active";
}

function activeLeasesFromHistory(leases: SessionLeaseRecord[]): SessionLeaseRecord[] {
  const latest = new Map<string, SessionLeaseRecord>();

  for (const lease of leases) {
    latest.set(lease.leaseId, lease);
  }

  return [...latest.values()].filter(isLeaseActive);
}

function concurrencyInspectionFromState(
  state: SessionConcurrencyState,
  leases: SessionLeaseRecord[],
  contentions: SessionContentionRecord[],
): SessionConcurrencyInspection {
  const activeLeases = activeLeasesFromHistory(leases);
  const writer = activeLeases.find((lease) => lease.kind === "write");

  return {
    state,
    ...(writer ? { activeWriterLease: writer } : {}),
    activeReaderLeases: activeLeases.filter((lease) => lease.kind === "read"),
    leases,
    contentions,
  };
}

type LeaseMutationOutcome<T> = {
  value: T;
  workspace?: WorkspaceSnapshot;
  session?: SessionStateRecord;
  attachments?: AgentAttachmentRecord[];
  lineage?: SessionLineageEvent[];
  contentions?: SessionContentionRecord[];
};

function buildAttachmentRecord(
  session: SessionRecord,
  input: SessionAttachInput,
  now: string,
): AgentAttachmentRecord {
  const attachmentId = randomUUID();
  const leaseId = randomUUID();

  return {
    attachmentId,
    sessionId: session.id,
    workspaceId: session.workspaceId,
    agentId: input.agentId,
    adapterId: input.adapterId,
    displayName: input.displayName,
    status: "active",
    attachedAt: input.attachedAt ?? now,
    lastSeenAt: input.attachedAt ?? now,
    leaseId,
    leaseStatus: "active",
    leaseIssuedAt: now,
    ...(input.leaseExpiresAt ? { leaseExpiresAt: input.leaseExpiresAt } : {}),
    ...(input.resumedFromAttachmentId ? { resumedFromAttachmentId: input.resumedFromAttachmentId } : {}),
    ...(input.capabilitiesProfile ? { capabilitiesProfile: input.capabilitiesProfile } : {}),
    ...(input.policyProfile ? { policyProfile: input.policyProfile } : {}),
    ...(input.generatedRoot ? { generatedRoot: input.generatedRoot, generatedAt: now } : {}),
    ...(input.warnings?.length ? { warnings: input.warnings } : {}),
  };
}

function closeAttachment(
  attachment: AgentAttachmentRecord,
  input: SessionDetachInput,
  now: string,
): AgentAttachmentRecord {
  return {
    ...attachment,
    status: "detached",
    detachedAt: input.detachedAt ?? now,
    leaseStatus: "released",
    lastSeenAt: input.detachedAt ?? now,
  };
}

function mergeLegacyAttachments(
  current: AgentAttachmentRecord[],
  attachedAgents: AttachedAgentSession[],
  session: SessionRecord,
  now: string,
): AgentAttachmentRecord[] {
  const next = [...current];

  for (const agent of attachedAgents) {
    const activeMatch = next.find(
      (attachment) =>
        attachment.agentId === agent.agentId &&
        attachment.adapterId === agent.adapterId &&
        attachment.status === "active",
    );

    if (activeMatch) {
      activeMatch.lastSeenAt = agent.lastSeenAt ?? now;
      if (agent.capabilitiesProfile) {
        activeMatch.capabilitiesProfile = agent.capabilitiesProfile;
      }
      continue;
    }

    next.push({
      attachmentId: randomUUID(),
      sessionId: session.id,
      workspaceId: session.workspaceId,
      agentId: agent.agentId,
      adapterId: agent.adapterId,
      displayName: agent.displayName,
      status: "active",
      attachedAt: agent.attachedAt,
      ...(agent.lastSeenAt ? { lastSeenAt: agent.lastSeenAt } : { lastSeenAt: agent.attachedAt }),
      leaseId: randomUUID(),
      leaseStatus: "active",
      leaseIssuedAt: agent.attachedAt,
      ...(agent.capabilitiesProfile ? { capabilitiesProfile: agent.capabilitiesProfile } : {}),
    });
  }

  return next;
}

function readLegacyAttachedAgents(session: SessionStateRecord | LegacySessionShape): AttachedAgentSession[] {
  const legacy = session as LegacySessionShape;
  return legacy.attachedAgents ?? [];
}

export class FileSessionStore {
  constructor(private readonly stateRoot: string) {}

  sessionRoot(sessionId: string): string {
    return join(this.stateRoot, "sessions", sessionId);
  }

  private paths(sessionId: string): SessionPaths {
    const root = this.sessionRoot(sessionId);
    return {
      root,
      workspaceJson: join(root, "workspace.json"),
      sessionJson: join(root, "session.json"),
      attachmentsJson: join(root, "attachments.json"),
      concurrencyJson: join(root, "concurrency.json"),
      leasesJsonl: join(root, "leases.jsonl"),
      contentionsJsonl: join(root, "contentions.jsonl"),
      lineageJsonl: join(root, "lineage.jsonl"),
      approvalsJsonl: join(root, "approvals.jsonl"),
      operationsJsonl: join(root, "operations.jsonl"),
      kvJson: join(root, "kv.json"),
      checkpointsDir: join(root, "checkpoints"),
      generatedDir: join(root, "generated"),
    };
  }

  generatedRoot(sessionId: string, adapterId: string): string {
    return join(this.sessionRoot(sessionId), "generated", adapterId);
  }

  async initialize(workspace: WorkspaceDefinition, session: SessionRecord): Promise<void> {
    const now = session.createdAt;
    const root = this.paths(session.id);
    await ensureDir(root.root);
    await ensureDir(root.checkpointsDir);

    const workspaceSnapshot = createWorkspaceSnapshot(workspace, now);
    const attachments = mergeLegacyAttachments([], session.attachedAgents, session, now);
    const concurrency = normalizeConcurrencyState(session.concurrency, now);
    const lineage: SessionLineageEvent[] = [
      {
        eventId: randomUUID(),
        sessionId: session.id,
        workspaceId: session.workspaceId,
        kind: "session.created",
        at: now,
        actor: {
          kind: "system",
          id: "ash",
        },
        message: "Session created",
        data: {
          sessionId: session.id,
          workspaceId: session.workspaceId,
        },
      },
    ];

    await atomicWriteJson(root.workspaceJson, workspaceSnapshot);
    await atomicWriteJson(
      root.sessionJson,
      this.composeSessionRecord(session, attachments, lineage, concurrency, []),
    );
    await atomicWriteJson(root.attachmentsJson, attachments);
    await atomicWriteJson(root.concurrencyJson, concurrency);
    await writeFile(root.leasesJsonl, "", "utf8");
    await writeFile(root.contentionsJsonl, "", "utf8");
    await writeFile(root.lineageJsonl, `${lineage.map((event) => JSON.stringify(event)).join("\n")}\n`, "utf8");
    await atomicWriteJson(root.kvJson, {});
  }

  async createSession(workspace: WorkspaceDefinition, options: SessionCreateOptions = {}): Promise<SessionRecord> {
    const now = options.createdAt ?? new Date().toISOString();
    const session: SessionRecord = {
      id: options.sessionId ?? randomUUID(),
      workspaceId: workspace.id,
      createdAt: now,
      updatedAt: now,
      status: "active",
      attachedAgents: [],
    };

    await this.initialize(workspace, session);
    return session;
  }

  async resumeSession(sessionId: string, leaseId?: string): Promise<SessionInspection> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const now = new Date().toISOString();
    const session = {
      ...snapshot.session,
      status: "active" as const,
      updatedAt: now,
      revision: snapshot.session.revision + 1,
    };
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "session.resumed" as const,
        at: now,
        actor: {
          kind: "system" as const,
          id: "ash",
        },
        message: "Session resumed",
        data: {
          resumedFromSessionId: snapshot.session.resumedFromSessionId ?? sessionId,
        },
      },
    ];

    await this.writeSessionSnapshot(
      sessionId,
      snapshot.workspace,
      session,
      snapshot.attachments,
      lineage,
      snapshot.concurrency,
    );
    return this.inspectSession(sessionId);
  }

  async attachAgent(
    sessionId: string,
    input: SessionAttachInput,
    leaseId?: string,
  ): Promise<AgentAttachmentRecord> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const now = new Date().toISOString();
    const attachment = buildAttachmentRecord(
      {
        id: sessionId,
        workspaceId: snapshot.workspace.id,
        createdAt: snapshot.session.startedAt,
        updatedAt: snapshot.session.updatedAt,
        status: snapshot.session.status,
        attachedAgents: [],
      },
      input,
      now,
    );
    const attachments = [...snapshot.attachments, attachment];
    const session = {
      ...snapshot.session,
      updatedAt: now,
      revision: snapshot.session.revision + 1,
      activeAttachmentIds: [...snapshot.session.activeAttachmentIds, attachment.attachmentId],
      summary: createSessionSummary(snapshot.session, attachments, snapshot.lineage, snapshot.contentions),
    };
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "agent.attached" as const,
        at: now,
        actor: {
          kind: "agent" as const,
          id: attachment.agentId,
          agentId: attachment.agentId,
          attachmentId: attachment.attachmentId,
        },
        message: `Agent attached: ${attachment.displayName}`,
        data: {
          agentId: attachment.agentId,
          adapterId: attachment.adapterId,
          attachmentId: attachment.attachmentId,
          leaseId: attachment.leaseId,
        },
      },
    ];

    await this.writeSessionSnapshot(sessionId, snapshot.workspace, session, attachments, lineage, snapshot.concurrency);
    return attachment;
  }

  async detachAgent(
    sessionId: string,
    input: SessionDetachInput,
    leaseId?: string,
  ): Promise<AgentAttachmentRecord> {
    await this.ensureWriteAccess(sessionId, leaseId, "write", "Detachment blocked by active lease");
    const snapshot = await this.readSessionSnapshot(sessionId);
    const current = snapshot.attachments.find((attachment) => attachment.attachmentId === input.attachmentId);

    if (!current) {
      throw new Error(`Unknown attachment: ${input.attachmentId}`);
    }

    const detachedAt = input.detachedAt ?? new Date().toISOString();
    const attachment = closeAttachment(current, input, detachedAt);
    const attachments = snapshot.attachments.map((item) =>
      item.attachmentId === attachment.attachmentId ? attachment : item,
    );
    const session = {
      ...snapshot.session,
      updatedAt: detachedAt,
      revision: snapshot.session.revision + 1,
      activeAttachmentIds: snapshot.session.activeAttachmentIds.filter((id) => id !== attachment.attachmentId),
      summary: createSessionSummary(snapshot.session, attachments, snapshot.lineage, snapshot.contentions),
    };
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "agent.detached" as const,
        at: detachedAt,
        actor: {
          kind: "agent" as const,
          id: attachment.agentId,
          agentId: attachment.agentId,
          attachmentId: attachment.attachmentId,
        },
        message: `Agent detached: ${attachment.displayName}`,
        data: {
          agentId: attachment.agentId,
          adapterId: attachment.adapterId,
          attachmentId: attachment.attachmentId,
          reason: input.reason,
        },
      },
    ];

    await this.writeSessionSnapshot(sessionId, snapshot.workspace, session, attachments, lineage, snapshot.concurrency);
    return attachment;
  }

  async updateAttachment(
    sessionId: string,
    attachmentId: string,
    patch: Partial<Pick<AgentAttachmentRecord, "generatedRoot" | "generatedAt" | "warnings" | "lastSeenAt">>,
    leaseId?: string,
  ): Promise<AgentAttachmentRecord> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const current = snapshot.attachments.find((attachment) => attachment.attachmentId === attachmentId);

    if (!current) {
      throw new Error(`Unknown attachment: ${attachmentId}`);
    }

    const updated: AgentAttachmentRecord = {
      ...current,
      ...patch,
    };
    const attachments = snapshot.attachments.map((attachment) =>
      attachment.attachmentId === attachmentId ? updated : attachment,
    );
    const session = {
      ...snapshot.session,
      updatedAt: patch.generatedAt ?? patch.lastSeenAt ?? new Date().toISOString(),
      revision: snapshot.session.revision + 1,
      summary: createSessionSummary(snapshot.session, attachments, snapshot.lineage, snapshot.contentions),
    };

    await this.writeSessionSnapshot(sessionId, snapshot.workspace, session, attachments, snapshot.lineage, snapshot.concurrency);
    return updated;
  }

  async inspectSession(sessionId: string): Promise<SessionInspection> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const summary =
      snapshot.session.summary ??
      createSessionSummary(snapshot.session, snapshot.attachments, snapshot.lineage, snapshot.contentions);
    const root = this.paths(sessionId);
    const inspection = concurrencyInspectionFromState(snapshot.concurrency, snapshot.leases, snapshot.contentions);
    const approvals = await readJsonl<ApprovalLogEntry>(root.approvalsJsonl);
    const generatedEntries = await listFilesRecursive(root.generatedDir);
    const generatedArtifacts = generatedEntries.reduce<Record<string, { root: string; files: string[] }>>(
      (accumulator, entryPath) => {
        const parts = entryPath.split(/[\\/]/).filter(Boolean);
        const [adapterId, ...rest] = parts;

        if (!adapterId) {
          return accumulator;
        }

        const current = accumulator[adapterId] ?? {
          root: join(root.generatedDir, adapterId),
          files: [],
        };
        current.files.push(rest.length > 0 ? rest.join("/") : parts.slice(1).join("/"));
        accumulator[adapterId] = current;
        return accumulator;
      },
      {},
    );

    return {
      workspace: snapshot.workspace,
      session: {
        ...snapshot.session,
        summary,
      },
      attachments: snapshot.attachments,
      activeAttachments: snapshot.attachments.filter((attachment) => attachment.status === "active"),
      lineage: snapshot.lineage,
      concurrency: inspection,
      contentions: snapshot.contentions,
      leases: snapshot.leases,
      approvals,
      generatedArtifacts,
      summary,
      paths: {
        sessionJson: root.sessionJson,
        workspaceJson: root.workspaceJson,
        attachmentsJson: root.attachmentsJson,
        concurrencyJson: root.concurrencyJson,
        leasesJsonl: root.leasesJsonl,
        contentionsJsonl: root.contentionsJsonl,
        lineageJsonl: root.lineageJsonl,
        approvalsJsonl: root.approvalsJsonl,
        operationsJsonl: root.operationsJsonl,
        kvJson: root.kvJson,
        checkpointsDir: root.checkpointsDir,
        generatedDir: root.generatedDir,
      },
    };
  }

  async loadSession(sessionId: string): Promise<SessionRecord> {
    const inspection = await this.inspectSession(sessionId);

    return {
      id: sessionId,
      workspaceId: inspection.workspace.id,
      createdAt: inspection.session.startedAt,
      updatedAt: inspection.session.updatedAt,
      status: inspection.session.status,
      attachedAgents: toActiveAttachedAgents(inspection.attachments),
      workspace: inspection.workspace,
      session: inspection.session,
      attachments: inspection.attachments,
      lineage: inspection.lineage,
      concurrency: inspection.concurrency.state,
    };
  }

  async acquireReadLease(
    sessionId: string,
    holder: SessionActorRef,
    reason: string,
    operationClass: SessionAccessClass = "read",
  ): Promise<SessionLeaseRecord> {
    return this.acquireLease(sessionId, {
      kind: "read",
      holder,
      reason,
      operationClass,
    });
  }

  async acquireWriteLease(
    sessionId: string,
    holder: SessionActorRef,
    reason: string,
    operationClass: SessionAccessClass = "write",
  ): Promise<SessionLeaseRecord> {
    return this.acquireLease(sessionId, {
      kind: "write",
      holder,
      reason,
      operationClass,
    });
  }

  async releaseLease(
    sessionId: string,
    leaseId: string,
    holder: SessionActorRef,
    reason = "lease released",
  ): Promise<SessionLeaseRecord> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const current = snapshot.leases.find((lease) => lease.leaseId === leaseId && lease.status === "active");

    if (!current) {
      throw new Error(`Unknown active lease: ${leaseId}`);
    }

    if (
      current.holder.kind !== holder.kind ||
      current.holder.id !== holder.id ||
      current.holder.agentId !== holder.agentId ||
      current.holder.attachmentId !== holder.attachmentId
    ) {
      throw new Error(`Lease ${leaseId} is not held by the supplied actor`);
    }

    const now = new Date().toISOString();
    const released: SessionLeaseRecord = {
      ...current,
      status: "released",
      releasedAt: now,
      reason,
    };
    const leases = [...snapshot.leases, released];
    const concurrency = this.applyConcurrencyTransition(snapshot.concurrency, released, now);
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "concurrency.lease.released" as const,
        at: now,
        actor: holder,
        message: reason,
        data: {
          leaseId,
          leaseKind: current.kind,
          operationClass: current.operationClass,
        },
      },
    ];

    await appendJsonl(this.paths(sessionId).leasesJsonl, released);
    await this.writeSessionSnapshot(
      sessionId,
      snapshot.workspace,
      {
        ...snapshot.session,
        updatedAt: now,
        revision: snapshot.session.revision + 1,
        concurrency,
        summary: createSessionSummary(snapshot.session, snapshot.attachments, lineage, snapshot.contentions),
      },
      snapshot.attachments,
      lineage,
      concurrency,
    );

    return released;
  }

  private async acquireLease(
    sessionId: string,
    request: Omit<SessionLeaseRequest, "sessionId" | "workspaceId" | "now">,
  ): Promise<SessionLeaseRecord> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const now = new Date().toISOString();
    const evaluated = evaluateLeaseRequest(snapshot.concurrency, snapshot.leases, {
      sessionId,
      workspaceId: snapshot.workspace.id,
      now,
      ...request,
    });

    if (!evaluated.granted) {
      const contention = evaluated.contention;
      const concurrency = {
        ...snapshot.concurrency,
        revision: snapshot.concurrency.revision + 1,
        updatedAt: now,
        contentionCount: snapshot.concurrency.contentionCount + 1,
        lastContentionAt: now,
      };
      const lineage = [
        ...snapshot.lineage,
        {
          eventId: randomUUID(),
          sessionId,
          workspaceId: snapshot.workspace.id,
          kind: "concurrency.contention" as const,
          at: now,
          actor: request.holder,
          message: contention.reason,
          data: {
            blockingLeaseIds: contention.blockingLeaseIds,
            blockingLeaseKinds: contention.blockingLeaseKinds,
            requestedKind: request.kind,
            requestedOperationClass: request.operationClass,
          },
        },
      ];

      await appendJsonl(this.paths(sessionId).contentionsJsonl, contention);
      await this.writeSessionSnapshot(
        sessionId,
        snapshot.workspace,
        {
          ...snapshot.session,
          updatedAt: now,
          revision: snapshot.session.revision + 1,
          concurrency,
          summary: createSessionSummary(snapshot.session, snapshot.attachments, lineage, [
            ...snapshot.contentions,
            contention,
          ]),
        },
        snapshot.attachments,
        lineage,
        concurrency,
      );
      throw new Error(`Lease contention: ${contention.reason}`);
    }

    const lease = evaluated.lease;
    const concurrency = this.applyConcurrencyTransition(snapshot.concurrency, lease, now);
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "concurrency.lease.acquired" as const,
        at: now,
        actor: request.holder,
        message: request.reason,
        data: {
          leaseId: lease.leaseId,
          leaseKind: lease.kind,
          operationClass: lease.operationClass,
        },
      },
    ];

    await appendJsonl(this.paths(sessionId).leasesJsonl, lease);
    await this.writeSessionSnapshot(
      sessionId,
      snapshot.workspace,
      {
        ...snapshot.session,
        updatedAt: now,
        revision: snapshot.session.revision + 1,
        concurrency,
        summary: createSessionSummary(snapshot.session, snapshot.attachments, lineage, snapshot.contentions),
      },
      snapshot.attachments,
      lineage,
      concurrency,
    );

    return lease;
  }

  private applyConcurrencyTransition(
    state: SessionConcurrencyState,
    lease: SessionLeaseRecord,
    now: string,
  ): SessionConcurrencyState {
    const base = {
      ...state,
      revision: state.revision + 1,
      updatedAt: now,
    };

    if (lease.status === "active") {
      return lease.kind === "write"
        ? { ...base, activeWriterLeaseId: lease.leaseId }
        : { ...base, activeReaderLeaseIds: [...state.activeReaderLeaseIds, lease.leaseId] };
    }

    if (lease.kind === "write") {
      const next: SessionConcurrencyState = { ...base, activeReaderLeaseIds: state.activeReaderLeaseIds };
      delete next.activeWriterLeaseId;
      return next;
    }

    return {
      ...base,
      activeReaderLeaseIds: state.activeReaderLeaseIds.filter((id) => id !== lease.leaseId),
    };
  }

  private async recordContention(
    sessionId: string,
    snapshot: Awaited<ReturnType<FileSessionStore["readSessionSnapshot"]>>,
    requestedKind: SessionLeaseKind,
    operationClass: SessionAccessClass,
    reason: string,
  ): Promise<void> {
    const now = new Date().toISOString();
    const blockingLeases = activeLeasesFromHistory(snapshot.leases);
    const contention: SessionContentionRecord = {
      contentionId: randomUUID(),
      sessionId,
      workspaceId: snapshot.workspace.id,
      at: now,
      requestedBy: defaultActor(),
      requestedKind,
      requestedOperationClass: operationClass,
      reason,
      blockingLeaseIds: blockingLeases.map((lease) => lease.leaseId),
      blockingLeaseKinds: blockingLeases.map((lease) => lease.kind),
      resolution: "rejected",
      details: {
        activeWriterLeaseId: snapshot.concurrency.activeWriterLeaseId ?? null,
        activeReaderLeaseIds: snapshot.concurrency.activeReaderLeaseIds,
      },
    };
    const concurrency = {
      ...snapshot.concurrency,
      revision: snapshot.concurrency.revision + 1,
      updatedAt: now,
      contentionCount: snapshot.concurrency.contentionCount + 1,
      lastContentionAt: now,
    };
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "concurrency.contention" as const,
        at: now,
        actor: defaultActor(),
        message: reason,
        data: {
          blockingLeaseIds: contention.blockingLeaseIds,
          blockingLeaseKinds: contention.blockingLeaseKinds,
          requestedKind,
          requestedOperationClass: operationClass,
        },
      },
    ];

    await appendJsonl(this.paths(sessionId).contentionsJsonl, contention);
    await this.writeSessionSnapshot(
      sessionId,
      snapshot.workspace,
      {
        ...snapshot.session,
        updatedAt: now,
        revision: snapshot.session.revision + 1,
        concurrency,
        summary: createSessionSummary(snapshot.session, snapshot.attachments, lineage, [
          ...snapshot.contentions,
          contention,
        ]),
      },
      snapshot.attachments,
      lineage,
      concurrency,
    );
  }

  private async ensureNoActiveWriter(
    sessionId: string,
    operationClass: SessionAccessClass,
    reason: string,
  ): Promise<void> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const writer = activeLeasesFromHistory(snapshot.leases).find((lease) => lease.kind === "write");

    if (writer) {
      await this.recordContention(sessionId, snapshot, "read", operationClass, reason);
      throw new Error(reason);
    }
  }

  private async ensureNoActiveLeases(
    sessionId: string,
    operationClass: SessionAccessClass,
    reason: string,
  ): Promise<void> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const active = activeLeasesFromHistory(snapshot.leases);

    if (active.length > 0) {
      await this.recordContention(sessionId, snapshot, "write", operationClass, reason);
      throw new Error(reason);
    }
  }

  private async ensureWriteAccess(
    sessionId: string,
    leaseId: string | undefined,
    operationClass: SessionAccessClass,
    reason: string,
    attachmentId?: string,
  ): Promise<void> {
    if (leaseId) {
      const snapshot = await this.readSessionSnapshot(sessionId);
      const lease = snapshot.leases.find(
        (item) => item.leaseId === leaseId && item.status === "active" && item.kind === "write",
      );

      if (!lease) {
        throw new Error(`Active write lease required: ${leaseId}`);
      }

      return;
    }

    if (attachmentId) {
      const snapshot = await this.readSessionSnapshot(sessionId);
      const activeWriter = activeLeasesFromHistory(snapshot.leases).find((lease) => lease.kind === "write");
      if (!activeWriter) {
        return;
      }

      if (activeWriter.holder.attachmentId === attachmentId) {
        return;
      }
    }

    await this.ensureNoActiveLeases(sessionId, operationClass, reason);
  }

  async saveSession(session: SessionRecord, leaseId?: string): Promise<void> {
    await this.ensureWriteAccess(session.id, leaseId, "write", "Session save blocked by active lease");
    const snapshot = await this.readSessionSnapshot(session.id);
    const now = new Date().toISOString();
    const mergedAttachments =
      session.attachments ?? mergeLegacyAttachments(snapshot.attachments, session.attachedAgents, session, now);
    const activeAttachments = mergedAttachments.filter((attachment) => attachment.status === "active");
    const nextSession = {
      ...snapshot.session,
      status: session.status,
      updatedAt: session.updatedAt,
      revision: snapshot.session.revision + 1,
      activeAttachmentIds: activeAttachments.map((attachment) => attachment.attachmentId),
      summary: createSessionSummary(snapshot.session, mergedAttachments, snapshot.lineage, snapshot.contentions),
    };
    const nextWorkspace = session.workspace ?? snapshot.workspace;
    const nextLineage = session.lineage ?? snapshot.lineage;

    await this.writeSessionSnapshot(
      session.id,
      nextWorkspace,
      nextSession,
      mergedAttachments,
      nextLineage,
      snapshot.concurrency,
    );
  }

  async appendApproval(record: ApprovalRecord): Promise<void> {
    await appendFile(
      join(this.sessionRoot(record.sessionId), "approvals.jsonl"),
      `${JSON.stringify(record)}\n`,
      "utf8",
    );
  }

  async appendOperationLog(record: OperationLogRecord): Promise<void> {
    await appendFile(
      join(this.sessionRoot(record.sessionId), "operations.jsonl"),
      `${JSON.stringify(record)}\n`,
      "utf8",
    );
  }

  async saveCheckpoint(checkpoint: SessionCheckpoint, leaseId?: string): Promise<void> {
    await this.ensureWriteAccess(checkpoint.sessionId, leaseId, "write", "Checkpoint save blocked by active lease");
    await atomicWriteJson(
      join(this.sessionRoot(checkpoint.sessionId), "checkpoints", `${checkpoint.id}.json`),
      checkpoint,
    );
  }

  async readKv(sessionId: string): Promise<Record<string, string>> {
    return readJson<Record<string, string>>(join(this.sessionRoot(sessionId), "kv.json"));
  }

  async writeKv(
    sessionId: string,
    kv: Record<string, string>,
    leaseId?: string,
    attachmentId?: string,
  ): Promise<void> {
    await this.ensureWriteAccess(
      sessionId,
      leaseId,
      "write",
      "Session kv write blocked by active lease",
      attachmentId,
    );
    await atomicWriteJson(join(this.sessionRoot(sessionId), "kv.json"), kv);
  }

  async writeGeneratedFiles(
    sessionId: string,
    adapterId: string,
    files: { path: string; content: string }[],
    leaseId?: string,
  ): Promise<void> {
    const root = this.generatedRoot(sessionId, adapterId);
    await ensureDir(root);

    await Promise.all(
      files.map(async (file) => {
        const outputPath = join(root, file.path);
        await ensureDir(dirname(outputPath));
        await writeFile(outputPath, file.content, "utf8");
      }),
    );

    const snapshot = await this.readSessionSnapshot(sessionId);
    const now = new Date().toISOString();
    const lineage = [
      ...snapshot.lineage,
      {
        eventId: randomUUID(),
        sessionId,
        workspaceId: snapshot.workspace.id,
        kind: "artifact.generated" as const,
        at: now,
        actor: {
          kind: "system" as const,
          id: "ash",
        },
        message: `Generated artifacts for ${adapterId}`,
        data: {
          adapterId,
          artifactCount: files.length,
          generatedRoot: root,
        },
      },
    ];

    await this.writeSessionSnapshot(
      sessionId,
      snapshot.workspace,
      snapshot.session,
      snapshot.attachments,
      lineage,
      snapshot.concurrency,
    );
  }

  async recordLineage(
    sessionId: string,
    event: Omit<SessionLineageEvent, "eventId">,
    leaseId?: string,
  ): Promise<SessionLineageEvent> {
    const snapshot = await this.readSessionSnapshot(sessionId);
    const record: SessionLineageEvent = {
      ...event,
      eventId: randomUUID(),
    };
    await this.appendLineage(record);
    await this.writeSessionSnapshot(
      sessionId,
      snapshot.workspace,
      {
        ...snapshot.session,
        updatedAt: event.at,
        revision: snapshot.session.revision + 1,
        summary: createSessionSummary(
          snapshot.session,
          snapshot.attachments,
          [...snapshot.lineage, record],
          snapshot.contentions,
        ),
      },
      snapshot.attachments,
      [...snapshot.lineage, record],
      snapshot.concurrency,
    );
    return record;
  }

  private async appendLineage(event: SessionLineageEvent): Promise<void> {
    await appendFile(
      this.paths(event.sessionId).lineageJsonl,
      `${JSON.stringify(event)}\n`,
      "utf8",
    );
  }

  private async readSessionSnapshot(sessionId: string): Promise<{
    workspace: WorkspaceSnapshot;
    session: SessionStateRecord;
    attachments: AgentAttachmentRecord[];
    lineage: SessionLineageEvent[];
    concurrency: SessionConcurrencyState;
    leases: SessionLeaseRecord[];
    contentions: SessionContentionRecord[];
  }> {
    const paths = this.paths(sessionId);
    const workspace = await readJson<WorkspaceSnapshot>(paths.workspaceJson);
    const session = await readJsonIfExists<SessionStateRecord>(paths.sessionJson);
    const attachments = (await readJsonIfExists<AgentAttachmentRecord[]>(paths.attachmentsJson)) ?? [];
    const concurrency = await readJsonIfExists<SessionConcurrencyState>(paths.concurrencyJson);
    const leases = await readJsonl<SessionLeaseRecord>(paths.leasesJsonl);
    const contentions = await readJsonl<SessionContentionRecord>(paths.contentionsJsonl);
    const lineage = await this.readLineage(sessionId);

    if (!session) {
      throw new Error(`Missing session state: ${paths.sessionJson}`);
    }

    const legacySession: SessionRecord = {
      id: sessionId,
      workspaceId: workspace.id,
      createdAt: session.startedAt,
      updatedAt: session.updatedAt,
      status: session.status,
      attachedAgents: readLegacyAttachedAgents(session),
    };
    const normalizedAttachments =
      attachments.length > 0
        ? attachments
        : mergeLegacyAttachments(
            [],
            legacySession.attachedAgents.length > 0
              ? legacySession.attachedAgents
              : session.activeAttachmentIds.map((attachmentId) => ({
                  agentId: attachmentId,
                  adapterId: "unknown",
                  displayName: attachmentId,
                  attachedAt: session.startedAt,
                })),
            legacySession,
            session.updatedAt,
          );

    return {
      workspace,
      session,
      attachments: normalizedAttachments,
      concurrency: normalizeConcurrencyState(concurrency ?? session.concurrency, session.updatedAt),
      leases,
      contentions,
      lineage,
    };
  }

  private async readLineage(sessionId: string): Promise<SessionLineageEvent[]> {
    const path = this.paths(sessionId).lineageJsonl;
    try {
      return readJsonl<SessionLineageEvent>(path);
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ENOENT") {
        return [];
      }

      throw error;
    }
  }

  private composeSessionRecord(
    session: SessionRecord,
    attachments: AgentAttachmentRecord[],
    lineage: SessionLineageEvent[],
    concurrency: SessionConcurrencyState,
    contentions: SessionContentionRecord[],
  ): SessionStateRecord {
    const activeAttachmentIds = attachments
      .filter((attachment) => attachment.status === "active")
      .map((attachment) => attachment.attachmentId);

    return {
      status: session.status,
      revision: 1,
      startedAt: session.createdAt,
      updatedAt: session.updatedAt,
      activeAttachmentIds,
      concurrency,
      summary: createSessionSummary(
        {
          status: session.status,
          revision: 1,
          startedAt: session.createdAt,
          updatedAt: session.updatedAt,
          activeAttachmentIds,
          concurrency,
        },
        attachments,
        lineage,
        contentions,
      ),
    };
  }

  private async writeSessionSnapshot(
    sessionId: string,
    workspace: WorkspaceSnapshot,
    session: SessionStateRecord,
    attachments: AgentAttachmentRecord[],
    lineage: SessionLineageEvent[],
    concurrency: SessionConcurrencyState,
  ): Promise<void> {
    const paths = this.paths(sessionId);
    await ensureDir(paths.root);
    await ensureDir(paths.checkpointsDir);
    await atomicWriteJson(paths.workspaceJson, workspace);
    await atomicWriteJson(paths.sessionJson, session);
    await atomicWriteJson(paths.attachmentsJson, attachments);
    await atomicWriteJson(paths.concurrencyJson, concurrency);
    await writeFile(paths.lineageJsonl, `${lineage.map((event) => JSON.stringify(event)).join("\n")}\n`, "utf8");
  }
}
