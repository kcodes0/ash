import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(repoRoot, "dist", "cli.js");

test("cli supports session lifecycle, lease control, and explanation surfaces", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-cli-"));

  try {
    const created = await execFileAsync(
      "node",
      [cliPath, "session", "create", "--attach", "codex-primary", "--approval-mode", "auto-approve"],
      { cwd },
    );
    const creation = JSON.parse(created.stdout);
    assert.ok(creation.sessionId);
    assert.ok(creation.attachmentId);

    const acquired = await execFileAsync(
      "node",
      [cliPath, "session", "lease", "acquire", "--session", creation.sessionId, "--attachment", creation.attachmentId, "--approval-mode", "auto-approve"],
      { cwd },
    );
    const lease = JSON.parse(acquired.stdout);
    assert.ok(lease.leaseId);

    const explained = await execFileAsync(
      "node",
      [cliPath, "operation", "explain", "--session", creation.sessionId, "--agent", "codex-primary", "--attachment", creation.attachmentId, "--operation", "shell.exec", "--input", "{\"command\":\"pwd\"}", "--approval-mode", "auto-approve"],
      { cwd },
    );
    const operationExplanation = JSON.parse(explained.stdout);
    assert.equal(operationExplanation.finalDecision, "require_approval");
    assert.equal(operationExplanation.isolation.plan.modeId, "workspace-only-local");
    assert.equal(operationExplanation.concurrency.allowed, true);

    const projected = await execFileAsync(
      "node",
      [cliPath, "adapter", "project", "--session", creation.sessionId, "--agent", "codex-primary", "--approval-mode", "auto-approve"],
      { cwd },
    );
    const projection = JSON.parse(projected.stdout);
    assert.equal(projection.adapterId, "codex");
    assert.ok(projection.diagnostics.artifactCount > 0);

    const policy = await execFileAsync(
      "node",
      [cliPath, "policy", "explain", "--agent", "readonly-reviewer", "--operation", "shell.exec", "--approval-mode", "auto-approve"],
      { cwd },
    );
    const explanation = JSON.parse(policy.stdout);
    assert.equal(explanation.evaluation.decision, "deny");

    const inspected = await execFileAsync(
      "node",
      [cliPath, "session", "inspect", "--session", creation.sessionId, "--approval-mode", "auto-approve"],
      { cwd },
    );
    const sessionInspection = JSON.parse(inspected.stdout);
    assert.equal(sessionInspection.isolation.modeId, "workspace-only-local");
    assert.equal(sessionInspection.inspection.concurrency.activeWriterLease.leaseId, lease.leaseId);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
