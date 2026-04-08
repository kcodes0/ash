import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AgentAdapter, AdapterProjection } from "../adapters/types.js";
import { JsonlApprovalDecisionStore, JsonlApprovalLedger } from "../approval/ledger.js";
import { createApprovalBroker, type ApprovalBroker } from "../approval/broker.js";
import { deriveApprovalFingerprint } from "../approval/fingerprint.js";
import type { RegisteredOperation, OperationInvocation, OperationResult } from "../models/operation.js";
import type { AgentAttachmentRecord, SessionInspection, SessionRecord } from "../models/session.js";
import type { WorkspaceAgentDefinition, WorkspaceDefinition } from "../models/workspace.js";
import { PolicyEngine } from "../policy/engine.js";
import { FileSessionStore } from "../session/file-session-store.js";
import { ExtensionRegistry } from "../extensions/registry.js";
import { validateSchemaValue } from "../validation/schema.js";
import { AshError } from "../util/errors.js";
import { stableStringify } from "../util/format.js";
import type { InvocationExplanation } from "./explanations.js";
import type { SessionAccessClass, SessionActorRef, SessionLeaseRecord } from "../concurrency/types.js";
import {
  createPermissiveIsolationBackend,
  createWorkspaceOnlyLocalIsolationBackend,
  type IsolationBackend,
  type IsolationExplanation,
} from "../isolation/index.js";

export class AshKernel {
  private readonly operations = new Map<string, RegisteredOperation<any, any>>();
  private readonly adapters = new Map<string, AgentAdapter>();
  private readonly isolationBackend: IsolationBackend;

  constructor(
    private readonly workspace: WorkspaceDefinition,
    private readonly sessionStore: FileSessionStore,
    private readonly policyEngine = new PolicyEngine(),
    private readonly extensions = new ExtensionRegistry(),
  ) {
    this.isolationBackend =
      workspace.isolation?.mode === "workspace-only-local"
        ? createWorkspaceOnlyLocalIsolationBackend({
            ...(workspace.isolation.allowedEnvKeys
              ? { allowedEnvKeys: workspace.isolation.allowedEnvKeys }
              : {}),
            ...(workspace.isolation.allowShell !== undefined
              ? { allowShell: workspace.isolation.allowShell }
              : {}),
            ...(workspace.isolation.shellExecutable
              ? { shellExecutable: workspace.isolation.shellExecutable }
              : {}),
          })
        : createPermissiveIsolationBackend();
  }

  private buildApprovalBroker(sessionId: string): ApprovalBroker {
    return createApprovalBroker({
      mode: this.workspace.approval?.mode ?? "interactive-terminal",
      ...(this.workspace.approval?.fallbackMode
        ? { fallbackMode: this.workspace.approval.fallbackMode }
        : {}),
      ...(this.workspace.approval?.operatorLabel
        ? { operatorLabel: this.workspace.approval.operatorLabel }
        : {}),
      ...(this.workspace.policy.approval ? { approvalPolicy: this.workspace.policy.approval } : {}),
      ledger: new JsonlApprovalLedger(join(this.sessionStore.sessionRoot(sessionId), "approvals.jsonl")),
      decisionStore: new JsonlApprovalDecisionStore(
        join(this.workspace.stateRoot, "approval-overrides.jsonl"),
      ),
    });
  }

  private getWorkspaceAgent(agentId: string): WorkspaceAgentDefinition {
    const agent = this.workspace.agents.find((item) => item.id === agentId);

    if (!agent) {
      throw new AshError(`Unknown workspace agent: ${agentId}`, "ERR_WORKSPACE_AGENT_UNKNOWN", {
        agentId,
      });
    }

    return agent;
  }

  private getOperation(operationId: string): RegisteredOperation<any, any> {
    const operation = this.operations.get(operationId);

    if (!operation) {
      throw new AshError(`Unknown operation: ${operationId}`, "ERR_OPERATION_UNKNOWN", {
        operationId,
      });
    }

    return operation;
  }

  private summarizeInput(input: unknown): string {
    const serialized = stableStringify(input);
    return serialized.length > 240 ? `${serialized.slice(0, 237)}...` : serialized;
  }

  private toActor(attachment: AgentAttachmentRecord): SessionActorRef {
    return {
      kind: "agent",
      id: attachment.agentId,
      agentId: attachment.agentId,
      attachmentId: attachment.attachmentId,
    };
  }

  private classifyAccess(operation: RegisteredOperation<any, any>, input: unknown): SessionAccessClass {
    switch (operation.metadata.id) {
      case "fs.read_text":
      case "data.json_query":
      case "session.kv_get":
        return "read";
      case "fs.write_text":
      case "session.kv_set":
        return "write";
      case "shell.exec":
        return "process";
      case "http.fetch": {
        const method = ((input as { method?: string }).method ?? "GET").toUpperCase();
        return method === "GET" ? "read" : "external-mutate";
      }
      case "sqlite.query": {
        const mode = (input as { mode?: string }).mode ?? "all";
        return mode === "run" ? "write" : "read";
      }
      default:
        if (operation.metadata.sideEffects === "read") {
          return "read";
        }
        if (operation.metadata.sideEffects === "process") {
          return "process";
        }
        if (operation.metadata.sideEffects === "external") {
          return "external-mutate";
        }
        return "write";
    }
  }

  private requiresWriterLease(accessClass: SessionAccessClass): boolean {
    return accessClass === "write" || accessClass === "process" || accessClass === "external-mutate";
  }

  private buildIsolationPlan(
    operation: RegisteredOperation<any, any>,
    input: unknown,
    context: OperationInvocation["context"],
  ): IsolationExplanation | undefined {
    if (operation.metadata.id !== "shell.exec") {
      return undefined;
    }

    const shellInput = input as { command: string; args?: string[]; cwd?: string };
    return this.isolationBackend.plan({
      workspaceRoot: this.workspace.root,
      command: shellInput.command,
      args: shellInput.args ?? [],
      baseEnvironment: process.env as Record<string, string>,
      ...(shellInput.cwd ? { cwd: shellInput.cwd } : {}),
      ...(this.workspace.isolation?.allowedEnvKeys
        ? { allowedEnvKeys: this.workspace.isolation.allowedEnvKeys }
        : {}),
      sessionId: context.sessionId,
      agentId: context.agentId,
    });
  }

  private async explainInvocationInternal<TInput>(
    invocation: OperationInvocation<TInput>,
  ): Promise<{
    explanation: InvocationExplanation;
    operation: RegisteredOperation<any, any>;
    attachment: AgentAttachmentRecord;
  }> {
    const operation = this.getOperation(invocation.operationId);
    validateSchemaValue(operation.metadata.inputSchema, invocation.input);
    const attachment = await this.resolveAttachment(
      invocation.context.sessionId,
      invocation.context.agentId,
      invocation.context.attachmentId,
    );
    const inspection = await this.sessionStore.inspectSession(invocation.context.sessionId);
    const policy = this.policyEngine.explain(this.workspace.policy, operation, invocation.context.agentId, {
      ...(invocation.context.targets?.filesystemPaths
        ? { paths: invocation.context.targets.filesystemPaths }
        : {}),
      ...(invocation.context.targets?.httpUrls ? { httpUrls: invocation.context.targets.httpUrls } : {}),
      ...(invocation.context.targets?.httpMethod
        ? { httpMethod: invocation.context.targets.httpMethod }
        : {}),
    });
    const accessClass = this.classifyAccess(operation, invocation.input);
    const isolationPlan = this.buildIsolationPlan(operation, invocation.input, invocation.context);
    const activeWriterLease = inspection.concurrency.activeWriterLease;
    const requiresWriteLease = this.requiresWriterLease(accessClass);
    const requesterOwnsWriterLease =
      !!activeWriterLease && activeWriterLease.holder.attachmentId === attachment.attachmentId;

    const concurrency: InvocationExplanation["concurrency"] = requiresWriteLease
      ? activeWriterLease
        ? requesterOwnsWriterLease
          ? {
              mode: inspection.concurrency.state.mode,
              accessClass,
              requiresWriteLease,
              activeWriterLease,
              allowed: true,
              reason: "Attachment holds the active writer lease.",
            }
          : {
              mode: inspection.concurrency.state.mode,
              accessClass,
              requiresWriteLease,
              activeWriterLease,
              allowed: false,
              reason: "Another attachment holds the active writer lease.",
            }
        : {
            mode: inspection.concurrency.state.mode,
            accessClass,
            requiresWriteLease,
            allowed: false,
            reason: "A writer lease is required for this operation class.",
          }
      : {
          mode: inspection.concurrency.state.mode,
          accessClass,
          requiresWriteLease,
          ...(activeWriterLease ? { activeWriterLease } : {}),
          allowed: true,
          reason:
            !activeWriterLease
              ? "Read access is allowed because no writer lease is active."
              : requesterOwnsWriterLease
                ? "Read access is allowed because the attachment holds the active writer lease."
                : "Read access is allowed under single-writer-multi-reader semantics.",
        };

    const isolation = isolationPlan
      ? {
          applicable: true,
          plan: isolationPlan,
          allowed: isolationPlan.decision === "allow",
          reason: isolationPlan.reason,
        }
      : {
          applicable: false,
          allowed: true,
          reason: "No child-process isolation plan is required for this operation.",
        };

    let finalDecision: InvocationExplanation["finalDecision"];
    if (!concurrency.allowed || !isolation.allowed || policy.evaluation.decision === "deny") {
      finalDecision = "deny";
    } else if (policy.evaluation.decision === "require_approval") {
      finalDecision = "require_approval";
    } else {
      finalDecision = "allow";
    }

    return {
      operation,
      attachment,
      explanation: {
        operationId: operation.metadata.id,
        agentId: invocation.context.agentId,
        attachmentId: attachment.attachmentId,
        finalDecision,
        policy: {
          evaluation: policy.evaluation,
          requiredCapabilities: operation.metadata.requiredCapabilities.map((item) => item.capability),
        },
        approval: {
          consulted: policy.evaluation.decision === "require_approval",
          ...(this.workspace.approval?.mode ? { brokerMode: this.workspace.approval.mode } : {}),
          reason:
            policy.evaluation.decision === "require_approval"
              ? "Policy requires approval before execution."
              : "Approval broker is not consulted for this invocation path.",
        },
        concurrency,
        isolation,
        reasons: [
          policy.evaluation.reason,
          concurrency.reason,
          isolation.reason,
        ],
      },
    };
  }

  private async resolveAttachment(
    sessionId: string,
    agentId: string,
    attachmentId?: string,
  ): Promise<AgentAttachmentRecord> {
    const inspection = await this.sessionStore.inspectSession(sessionId);

    if (attachmentId) {
      const match = inspection.attachments.find((attachment) => attachment.attachmentId === attachmentId);
      if (!match) {
        throw new AshError(`Unknown attachment: ${attachmentId}`, "ERR_ATTACHMENT_UNKNOWN", {
          sessionId,
          attachmentId,
        });
      }
      if (match.agentId !== agentId) {
        throw new AshError("Attachment does not belong to the invoking agent", "ERR_ATTACHMENT_AGENT_MISMATCH", {
          attachmentId,
          agentId,
          attachmentAgentId: match.agentId,
        });
      }
      if (match.status !== "active") {
        throw new AshError("Attachment is not active", "ERR_ATTACHMENT_INACTIVE", {
          attachmentId,
          status: match.status,
        });
      }
      return match;
    }

    const active = inspection.activeAttachments.find((attachment) => attachment.agentId === agentId);
    if (!active) {
      throw new AshError("No active attachment found for agent in this session", "ERR_ATTACHMENT_REQUIRED", {
        sessionId,
        agentId,
      });
    }

    return active;
  }

  registerOperation(operation: RegisteredOperation<any, any>): void {
    if (this.operations.has(operation.metadata.id)) {
      throw new Error(`Operation already registered: ${operation.metadata.id}`);
    }

    this.operations.set(operation.metadata.id, operation);
  }

  registerAdapter(adapter: AgentAdapter): void {
    if (this.adapters.has(adapter.id)) {
      throw new Error(`Adapter already registered: ${adapter.id}`);
    }

    this.adapters.set(adapter.id, adapter);
  }

  registerExtensionManifest(): ExtensionRegistry {
    return this.extensions;
  }

  listOperations(): RegisteredOperation<any, any>[] {
    return [...this.operations.values()];
  }

  async createSession(): Promise<SessionRecord> {
    return this.sessionStore.createSession(this.workspace, {
      sessionId: randomUUID(),
    });
  }

  async resumeSession(sessionId: string): Promise<SessionInspection> {
    return this.sessionStore.resumeSession(sessionId);
  }

  async inspectSession(sessionId: string): Promise<SessionInspection> {
    return this.sessionStore.inspectSession(sessionId);
  }

  async describeSession(sessionId: string): Promise<{
    inspection: SessionInspection;
    isolation: ReturnType<IsolationBackend["describe"]>;
  }> {
    return {
      inspection: await this.sessionStore.inspectSession(sessionId),
      isolation: this.isolationBackend.describe(),
    };
  }

  async attachAgent(session: SessionRecord, agent: WorkspaceAgentDefinition): Promise<SessionRecord> {
    await this.sessionStore.attachAgent(session.id, {
      agentId: agent.id,
      adapterId: agent.adapter,
      displayName: agent.displayName,
      ...(agent.policyProfile ? { capabilitiesProfile: agent.policyProfile, policyProfile: agent.policyProfile } : {}),
      generatedRoot: this.sessionStore.generatedRoot(session.id, agent.adapter),
    });

    return this.sessionStore.loadSession(session.id);
  }

  async attachWorkspaceAgent(sessionId: string, agentId: string): Promise<AgentAttachmentRecord> {
    const agent = this.getWorkspaceAgent(agentId);
    return this.sessionStore.attachAgent(sessionId, {
      agentId: agent.id,
      adapterId: agent.adapter,
      displayName: agent.displayName,
      ...(agent.policyProfile ? { capabilitiesProfile: agent.policyProfile, policyProfile: agent.policyProfile } : {}),
      generatedRoot: this.sessionStore.generatedRoot(sessionId, agent.adapter),
    });
  }

  async detachAttachment(sessionId: string, attachmentId: string, reason?: string): Promise<AgentAttachmentRecord> {
    return this.sessionStore.detachAgent(sessionId, {
      attachmentId,
      ...(reason ? { reason } : {}),
    });
  }

  async acquireWriteLease(sessionId: string, attachmentId: string, reason = "writer lease acquired"): Promise<SessionLeaseRecord> {
    const inspection = await this.sessionStore.inspectSession(sessionId);
    const attachment = inspection.activeAttachments.find((item) => item.attachmentId === attachmentId);

    if (!attachment) {
      throw new AshError("Unknown active attachment for writer lease", "ERR_ATTACHMENT_UNKNOWN", {
        sessionId,
        attachmentId,
      });
    }

    const existing = inspection.concurrency.activeWriterLease;
    if (existing && existing.holder.attachmentId === attachmentId) {
      return existing;
    }

    return this.sessionStore.acquireWriteLease(sessionId, this.toActor(attachment), reason);
  }

  async releaseLease(sessionId: string, leaseId: string): Promise<SessionLeaseRecord> {
    const inspection = await this.sessionStore.inspectSession(sessionId);
    const lease = inspection.leases.find((item) => item.leaseId === leaseId && item.status === "active");

    if (!lease) {
      throw new AshError("Unknown active lease", "ERR_LEASE_UNKNOWN", {
        sessionId,
        leaseId,
      });
    }

    return this.sessionStore.releaseLease(sessionId, leaseId, lease.holder);
  }

  explainPolicy(
    operationId: string,
    agentId: string,
    context: {
      paths?: string[];
      httpUrls?: string[];
      httpMethod?: string;
    } = {},
  ): ReturnType<PolicyEngine["explain"]> {
    const operation = this.getOperation(operationId);
    return this.policyEngine.explain(this.workspace.policy, operation, agentId, context);
  }

  async explainInvocation<TInput>(invocation: OperationInvocation<TInput>): Promise<InvocationExplanation> {
    const explained = await this.explainInvocationInternal(invocation);
    return explained.explanation;
  }

  async invoke<TInput, TOutput>(
    invocation: OperationInvocation<TInput>,
  ): Promise<OperationResult<TOutput>> {
    const explained = await this.explainInvocationInternal(invocation);
    const { operation, attachment, explanation } = explained;

    if (!explanation.concurrency.allowed) {
      if (explanation.concurrency.activeWriterLease && explanation.concurrency.activeWriterLease.holder.attachmentId !== attachment.attachmentId) {
        try {
          if (explanation.concurrency.requiresWriteLease) {
            await this.sessionStore.acquireWriteLease(
              invocation.context.sessionId,
              this.toActor(attachment),
              `Contention while invoking ${invocation.operationId}`,
              explanation.concurrency.accessClass,
            );
          } else {
            await this.sessionStore.acquireReadLease(
              invocation.context.sessionId,
              this.toActor(attachment),
              `Read contention while invoking ${invocation.operationId}`,
              explanation.concurrency.accessClass,
            );
          }
        } catch {
          // Contention logging is the side effect we care about here.
        }
      }

      throw new AshError(`Denied by concurrency policy: ${explanation.concurrency.reason}`, "ERR_CONCURRENCY_DENIED", {
        operationId: invocation.operationId,
        agentId: invocation.context.agentId,
        attachmentId: attachment.attachmentId,
        accessClass: explanation.concurrency.accessClass,
      });
    }

    if (!explanation.isolation.allowed) {
      throw new AshError(`Denied by isolation policy: ${explanation.isolation.reason}`, "ERR_ISOLATION_DENIED", {
        operationId: invocation.operationId,
        agentId: invocation.context.agentId,
        mode: explanation.isolation.plan?.modeId ?? this.isolationBackend.modeId,
      });
    }

    if (explanation.policy.evaluation.decision === "deny") {
      throw new AshError(`Denied by policy: ${explanation.policy.evaluation.reason}`, "ERR_POLICY_DENIED", {
        operationId: invocation.operationId,
        agentId: invocation.context.agentId,
        matchedRuleIds: explanation.policy.evaluation.matchedRuleIds,
      });
    }

    let approval: Awaited<ReturnType<ApprovalBroker["decide"]>> | undefined;
    if (explanation.finalDecision === "require_approval") {
      const requestId = randomUUID();
      const timestamp = new Date().toISOString();
      const request = {
        requestId,
        workspaceId: invocation.context.workspaceId,
        sessionId: invocation.context.sessionId,
        agentId: invocation.context.agentId,
        operationId: operation.metadata.id,
        operationDescription: operation.metadata.description,
        capabilityClass: operation.metadata.requiredCapabilities[0]?.capability ?? "unknown",
        requiredCapabilities: operation.metadata.requiredCapabilities.map((item) => item.capability),
        destructiveness: operation.metadata.destructiveness,
        inputSummary: this.summarizeInput(invocation.input),
        timestamp,
        fingerprint: deriveApprovalFingerprint({
          workspaceId: invocation.context.workspaceId,
          sessionId: invocation.context.sessionId,
          agentId: invocation.context.agentId,
          operationId: operation.metadata.id,
          operationDescription: operation.metadata.description,
          capabilityClass: operation.metadata.requiredCapabilities[0]?.capability ?? "unknown",
          requiredCapabilities: operation.metadata.requiredCapabilities.map((item) => item.capability),
          destructiveness: operation.metadata.destructiveness,
          inputSummary: this.summarizeInput(invocation.input),
          dryRunSupported: operation.metadata.dryRunSupported,
        }),
        dryRunSupported: operation.metadata.dryRunSupported,
      };

      approval = await this.buildApprovalBroker(invocation.context.sessionId).decide(request);
      if (approval.verdict !== "approved") {
        throw new AshError(`Approval denied: ${approval.reason}`, "ERR_APPROVAL_DENIED", {
          operationId: invocation.operationId,
          agentId: invocation.context.agentId,
          requestFingerprint: approval.requestFingerprint,
          mode: approval.mode,
        });
      }
    }

    const isolationPlan = this.buildIsolationPlan(operation, invocation.input, invocation.context);
    const runtimeContext = isolationPlan
      ? this.isolationBackend.prepareProcess({
          workspaceRoot: this.workspace.root,
          command: (invocation.input as { command: string }).command,
          args: (invocation.input as { args?: string[] }).args ?? [],
          baseEnvironment: process.env as Record<string, string>,
          ...((invocation.input as { cwd?: string }).cwd
            ? { cwd: (invocation.input as { cwd?: string }).cwd }
            : {}),
          ...(this.workspace.isolation?.allowedEnvKeys
            ? { allowedEnvKeys: this.workspace.isolation.allowedEnvKeys }
            : {}),
          sessionId: invocation.context.sessionId,
          agentId: invocation.context.agentId,
        })
      : undefined;

    const started = new Date().toISOString();
    const rawResult = (await operation.invoke(
      invocation.input,
      {
        ...invocation.context,
        ...(explanation.concurrency.activeWriterLease?.holder.attachmentId === attachment.attachmentId
          ? { leaseId: explanation.concurrency.activeWriterLease.leaseId }
          : {}),
        ...(runtimeContext
          ? {
              runtime: {
                process: {
                  cwd: runtimeContext.cwd,
                  env: runtimeContext.env,
                  shellAllowed: runtimeContext.shell,
                  isolationMode: this.isolationBackend.modeId,
                },
              },
            }
          : {}),
      },
    )) as OperationResult<TOutput>;
    const result: OperationResult<TOutput> = {
      ...rawResult,
      audit: {
        ...rawResult.audit,
        concurrencyAccessClass: explanation.concurrency.accessClass,
        concurrencyDecision: explanation.concurrency.allowed,
        isolationMode: this.isolationBackend.modeId,
        ...(approval ? { approvalRequestFingerprint: approval.requestFingerprint, approvalMode: approval.mode } : {}),
      },
    };
    const completed = new Date().toISOString();

    await this.sessionStore.appendOperationLog({
      id: randomUUID(),
      sessionId: invocation.context.sessionId,
      workspaceId: invocation.context.workspaceId,
      agentId: invocation.context.agentId,
      operationId: invocation.operationId,
      ...(attachment.attachmentId ? { attachmentId: attachment.attachmentId } : {}),
      invokedAt: started,
      completedAt: completed,
      simulated: result.simulated,
      success: result.ok,
      audit: {
        ...result.audit,
        policyReason: explanation.policy.evaluation.reason,
      },
    });

    return result;
  }

  async describeProjection(sessionId: string, agentId: string): Promise<AdapterProjection> {
    const agent = this.getWorkspaceAgent(agentId);
    const adapter = this.adapters.get(agent.adapter);

    if (!adapter) {
      throw new AshError(`Missing adapter: ${agent.adapter}`, "ERR_ADAPTER_UNKNOWN", {
        agentId,
        adapterId: agent.adapter,
      });
    }

    const projection = await adapter.describeProjection(this.workspace, agent);
    return {
      ...projection,
      artifacts: [
        ...projection.artifacts,
        {
          path: "projection.json",
          content: `${JSON.stringify(projection, null, 2)}\n`,
          kind: "metadata",
          disposable: true,
          description: "Projection manifest emitted by ash",
        },
      ],
    };
  }

  async projectAgent(sessionId: string, agentId: string): Promise<void> {
    const projection = await this.describeProjection(sessionId, agentId);
    const inspection = await this.sessionStore.inspectSession(sessionId);
    const relevantAttachments = inspection.activeAttachments.filter((attachment) => attachment.agentId === agentId);
    const extensionFiles = await Promise.all(
      this.extensions
        .list()
        .filter((manifest) => manifest.contributeProjection)
        .map((manifest) => manifest.contributeProjection!(this.workspace)),
    );

    await this.sessionStore.writeGeneratedFiles(sessionId, projection.adapterId, [
      ...projection.artifacts.map((artifact) => ({
        path: artifact.path,
        content: artifact.content,
      })),
      ...extensionFiles.flat(),
    ]);

    const generatedRoot = this.sessionStore.generatedRoot(sessionId, projection.adapterId);
    const generatedAt = new Date().toISOString();
    await Promise.all(
      relevantAttachments.map((attachment) =>
        this.sessionStore.updateAttachment(sessionId, attachment.attachmentId, {
          generatedRoot,
          generatedAt,
          warnings: projection.warnings.map((warning) => `[${warning.severity}] ${warning.code}: ${warning.message}`),
          lastSeenAt: generatedAt,
        }),
      ),
    );
  }
}
