import { createInterface } from "node:readline/promises";
import type {
  ApprovalBrokerMode,
  ApprovalDecision,
  ApprovalLogEntry,
  ApprovalPolicySet,
  ApprovalRequest,
  ApprovalVerdict,
} from "../models/policy.js";
import { ApprovalReplayMissError, ApprovalTransportError, ApprovalValidationError } from "./errors.js";
import { deriveFingerprintFromRequest } from "./fingerprint.js";
import { evaluateApprovalPolicy } from "./policy.js";
import {
  appendApprovalDecision,
  appendApprovalRequest,
  type ApprovalDecisionStore,
  type ApprovalLedger,
  JsonlApprovalDecisionStore,
} from "./ledger.js";

export interface ApprovalPrompt {
  prompt(request: ApprovalRequest): Promise<ApprovalVerdict>;
}

export interface ApprovalBrokerOptions {
  mode: ApprovalBrokerMode;
  approvalPolicy?: ApprovalPolicySet;
  ledger?: ApprovalLedger;
  decisionStore?: ApprovalDecisionStore;
  decisionStorePath?: string;
  operatorLabel?: string;
  fallbackMode?: Exclude<ApprovalBrokerMode, "recorded-override">;
  prompt?: ApprovalPrompt;
}

export interface ApprovalBroker {
  decide(request: ApprovalRequest): Promise<ApprovalDecision>;
}

function validateRequest(request: ApprovalRequest): void {
  const required: Array<keyof ApprovalRequest> = [
    "requestId",
    "workspaceId",
    "sessionId",
    "agentId",
    "operationId",
    "operationDescription",
    "capabilityClass",
    "inputSummary",
    "timestamp",
    "fingerprint",
  ];

  for (const key of required) {
    if (!String(request[key] ?? "").trim()) {
      throw new ApprovalValidationError(`Approval request is missing required field: ${key}`);
    }
  }

  if (!Array.isArray(request.requiredCapabilities)) {
    throw new ApprovalValidationError("Approval request requiredCapabilities must be an array");
  }
}

function makeDecision(
  request: ApprovalRequest,
  verdict: ApprovalVerdict,
  mode: ApprovalBrokerMode,
  source: ApprovalDecision["source"],
  reason: string,
  decidedBy: string,
): ApprovalDecision {
  return {
    requestId: request.requestId,
    requestFingerprint: request.fingerprint,
    mode,
    verdict,
    decidedAt: new Date().toISOString(),
    decidedBy,
    source,
    reason,
  };
}

export function createTerminalApprovalPrompt(
  input = process.stdin,
  output = process.stdout,
): ApprovalPrompt {
  return {
    async prompt(request: ApprovalRequest): Promise<ApprovalVerdict> {
      if (!input.isTTY || !output.isTTY) {
        throw new ApprovalTransportError(
          "Interactive approval requires an attached TTY; use auto-approve, auto-deny, or recorded-override instead",
        );
      }

      const rl = createInterface({ input, output });
      try {
        output.write(`\nash approval request\n`);
        output.write(`operation: ${request.operationId}\n`);
        output.write(`workspace: ${request.workspaceId}\n`);
        output.write(`agent: ${request.agentId}\n`);
        output.write(`capability: ${request.capabilityClass}\n`);
        output.write(`destructiveness: ${request.destructiveness}\n`);
        output.write(`input: ${request.inputSummary}\n`);

        const answer = (await rl.question("approve? [y/N] ")).trim().toLowerCase();
        return answer === "y" || answer === "yes" ? "approved" : "denied";
      } finally {
        rl.close();
      }
    },
  };
}

export function createApprovalBroker(options: ApprovalBrokerOptions): ApprovalBroker {
  const operatorLabel = options.operatorLabel ?? "ash-operator";
  const prompt = options.prompt ?? createTerminalApprovalPrompt();
  const fallbackMode = options.fallbackMode ?? "interactive-terminal";
  const decisionStore: ApprovalDecisionStore | undefined =
    options.decisionStore ??
    (options.decisionStorePath ? new JsonlApprovalDecisionStore(options.decisionStorePath) : undefined);

  async function record(entry: ApprovalLogEntry): Promise<void> {
    if (options.ledger) {
      await options.ledger.append(entry);
    }
  }

  async function resolveViaMode(request: ApprovalRequest, mode: ApprovalBrokerMode): Promise<ApprovalDecision> {
    if (mode === "auto-approve") {
      return makeDecision(request, "approved", mode, "automatic", "Approved by broker mode", operatorLabel);
    }

    if (mode === "auto-deny") {
      return makeDecision(request, "denied", mode, "automatic", "Denied by broker mode", operatorLabel);
    }

    const verdict = await prompt.prompt(request);
    return makeDecision(
      request,
      verdict,
      mode,
      "interactive",
      verdict === "approved" ? "Approved by terminal operator" : "Denied by terminal operator",
      operatorLabel,
    );
  }

  return {
    async decide(request: ApprovalRequest): Promise<ApprovalDecision> {
      validateRequest(request);
      const derivedFingerprint = deriveFingerprintFromRequest(request);
      if (request.fingerprint !== derivedFingerprint) {
        throw new ApprovalValidationError(
          "Approval request fingerprint does not match the derived stable fingerprint",
        );
      }

      const normalized = {
        ...request,
        fingerprint: derivedFingerprint,
      };

      await record({ kind: "request", request: normalized, recordedAt: normalized.timestamp });

      const policyResult = evaluateApprovalPolicy(options.approvalPolicy, normalized);
      if (policyResult?.decision === "allow") {
        const decision = makeDecision(
          normalized,
          "approved",
          options.mode,
          "policy",
          policyResult.reason,
          operatorLabel,
        );
        await record({ kind: "decision", request: normalized, decision, recordedAt: decision.decidedAt });
        if (decisionStore) {
          await decisionStore.save(normalized, decision);
        }
        return decision;
      }

      if (policyResult?.decision === "deny") {
        const decision = makeDecision(
          normalized,
          "denied",
          options.mode,
          "policy",
          policyResult.reason,
          operatorLabel,
        );
        await record({ kind: "decision", request: normalized, decision, recordedAt: decision.decidedAt });
        if (decisionStore) {
          await decisionStore.save(normalized, decision);
        }
        return decision;
      }

      if (options.mode === "recorded-override") {
        if (!decisionStore) {
          throw new ApprovalTransportError(
            "recorded-override mode requires a decision store path for replay-safe behavior",
          );
        }

        const recorded = await decisionStore.load(normalized.fingerprint);
        if (recorded) {
          const decision: ApprovalDecision = {
            ...recorded,
            mode: "recorded-override",
            source: "recorded",
          };
          await record({ kind: "decision", request: normalized, decision, recordedAt: decision.decidedAt });
          return decision;
        }

        const decision = await resolveViaMode(normalized, fallbackMode);
        await decisionStore.save(normalized, decision);
        await record({ kind: "decision", request: normalized, decision, recordedAt: decision.decidedAt });
        return decision;
      }

      const decision = await resolveViaMode(normalized, options.mode);
      await record({ kind: "decision", request: normalized, decision, recordedAt: decision.decidedAt });
      if (decisionStore) {
        await decisionStore.save(normalized, decision);
      }
      return decision;
    },
  };
}
