import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createApprovalBroker,
  createTerminalApprovalPrompt,
} from "../dist/approval/broker.js";
import { JsonlApprovalLedger } from "../dist/approval/ledger.js";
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

test("auto-approve logs request and decision", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ash-approval-"));
  const ledgerPath = join(dir, "approvals.jsonl");
  const request = makeRequest();
  const broker = createApprovalBroker({
    mode: "auto-approve",
    ledger: new JsonlApprovalLedger(ledgerPath),
    operatorLabel: "test-operator",
  });

  const decision = await broker.decide(request);
  assert.equal(decision.verdict, "approved");
  assert.equal(decision.source, "automatic");

  const ledger = readFileSync(ledgerPath, "utf8").trim().split("\n");
  assert.equal(ledger.length, 2);
  const parsedRequest = JSON.parse(ledger[0]);
  const parsedDecision = JSON.parse(ledger[1]);
  assert.equal(parsedRequest.kind, "request");
  assert.equal(parsedDecision.kind, "decision");
  assert.equal(parsedDecision.decision.requestFingerprint, request.fingerprint);
});

test("recorded-override replays an existing decision without prompting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ash-approval-"));
  const ledgerPath = join(dir, "approvals.jsonl");
  const storePath = join(dir, "recorded.jsonl");
  const request = makeRequest();

  const writer = createApprovalBroker({
    mode: "auto-approve",
    ledger: new JsonlApprovalLedger(ledgerPath),
    decisionStorePath: storePath,
  });
  const initial = await writer.decide(request);
  assert.equal(initial.verdict, "approved");

  const replayBroker = createApprovalBroker({
    mode: "recorded-override",
    ledger: new JsonlApprovalLedger(ledgerPath),
    decisionStorePath: storePath,
    prompt: {
      async prompt() {
        throw new Error("prompt should not be called for recorded replay");
      },
    },
  });

  const replayed = await replayBroker.decide(request);
  assert.equal(replayed.verdict, "approved");
  assert.equal(replayed.source, "recorded");
});

test("interactive terminal prompt can be injected for deterministic tests", async () => {
  const request = makeRequest();
  const broker = createApprovalBroker({
    mode: "interactive-terminal",
    prompt: {
      async prompt() {
        return "approved";
      },
    },
  });

  const decision = await broker.decide(request);
  assert.equal(decision.verdict, "approved");
  assert.equal(decision.source, "interactive");
});

test("fingerprint mismatches are rejected", async () => {
  const request = {
    ...makeRequest(),
    fingerprint: "wrong",
  };
  const broker = createApprovalBroker({
    mode: "auto-approve",
  });

  await assert.rejects(() => broker.decide(request), {
    name: "ApprovalValidationError",
  });
});
