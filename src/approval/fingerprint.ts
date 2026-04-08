import { createHash } from "node:crypto";
import type { ApprovalRequest } from "../models/policy.js";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }

  if (value && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((accumulator, key) => {
        accumulator[key] = canonicalize((value as Record<string, unknown>)[key]);
        return accumulator;
      }, {});
  }

  return value;
}

export interface ApprovalFingerprintInput {
  workspaceId: string;
  sessionId: string;
  agentId: string;
  operationId: string;
  operationDescription: string;
  capabilityClass: string;
  requiredCapabilities: string[];
  destructiveness: string;
  inputSummary: string;
  dryRunSupported: boolean;
}

export function deriveApprovalFingerprint(input: ApprovalFingerprintInput): string {
  const canonical = canonicalize({
    schemaVersion: 1,
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    agentId: input.agentId,
    operationId: input.operationId,
    operationDescription: input.operationDescription,
    capabilityClass: input.capabilityClass,
    requiredCapabilities: input.requiredCapabilities,
    destructiveness: input.destructiveness,
    inputSummary: input.inputSummary,
    dryRunSupported: input.dryRunSupported,
  });

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function deriveFingerprintFromRequest(request: ApprovalRequest): string {
  return deriveApprovalFingerprint({
    workspaceId: request.workspaceId,
    sessionId: request.sessionId,
    agentId: request.agentId,
    operationId: request.operationId,
    operationDescription: request.operationDescription,
    capabilityClass: request.capabilityClass,
    requiredCapabilities: request.requiredCapabilities,
    destructiveness: request.destructiveness,
    inputSummary: request.inputSummary,
    dryRunSupported: request.dryRunSupported,
  });
}
