import test from "node:test";
import assert from "node:assert/strict";
import { evaluateApprovalPolicy } from "../dist/approval/policy.js";
import { deriveApprovalFingerprint } from "../dist/approval/fingerprint.js";

function makeRequest(overrides = {}) {
  const request = {
    requestId: "req-1",
    workspaceId: "ws-1",
    sessionId: "sess-1",
    agentId: "agent-1",
    operationId: "shell.exec",
    operationDescription: "Execute a shell command",
    capabilityClass: "process.exec",
    requiredCapabilities: ["process.exec"],
    destructiveness: "moderate",
    inputSummary: "command=echo hello",
    timestamp: "2026-04-07T00:00:00.000Z",
    fingerprint: "",
    dryRunSupported: true,
    ...overrides,
  };

  return {
    ...request,
    fingerprint: deriveApprovalFingerprint(request),
  };
}

test("approval policy matches wildcard grants and denies", () => {
  const request = makeRequest();
  const policy = {
    defaults: [
      {
        id: "allow-fs-read",
        description: "Allow read-only fs access",
        effect: "allow",
        operationPatterns: ["fs.*"],
        capabilityPatterns: ["filesystem.read"],
        priority: 100,
      },
      {
        id: "deny-shell",
        description: "Deny shell operations",
        effect: "deny",
        operationPatterns: ["shell.*"],
        capabilityPatterns: ["process.*"],
        priority: 50,
      },
    ],
  };

  const evaluation = evaluateApprovalPolicy(policy, request);
  assert.equal(evaluation?.decision, "deny");
  assert.equal(evaluation?.matchedRuleIds[0], "deny-shell");
});

test("approval policy can pin a specific fingerprint", () => {
  const request = makeRequest();
  const policy = {
    defaults: [
      {
        id: "pin-request",
        description: "Pin a specific request fingerprint",
        effect: "allow",
        requestFingerprintPatterns: [request.fingerprint],
        priority: 10,
      },
    ],
  };

  const evaluation = evaluateApprovalPolicy(policy, request);
  assert.equal(evaluation?.decision, "allow");
  assert.equal(evaluation?.matchedRuleIds[0], "pin-request");
});
