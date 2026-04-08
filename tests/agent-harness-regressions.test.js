import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { createExampleRuntime } from "../dist/runtime/create-runtime.js";

const execFileAsync = promisify(execFile);
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(repoRoot, "dist", "cli.js");

test("session.kv_set works while the attachment holds the writer lease", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-agent-kv-"));
  const runtime = await createExampleRuntime({
    cwd,
    approvalMode: { mode: "auto-approve" },
  });

  try {
    const session = await runtime.kernel.createSession();
    const attachment = await runtime.kernel.attachWorkspaceAgent(session.id, "codex-primary");
    await runtime.kernel.acquireWriteLease(session.id, attachment.attachmentId, "kv write");

    const result = await runtime.kernel.invoke({
      operationId: "session.kv_set",
      input: { key: "feature", value: "snack-oracle" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: attachment.attachmentId,
      },
    });
    assert.equal(result.ok, true);

    const readBack = await runtime.kernel.invoke({
      operationId: "session.kv_get",
      input: { key: "feature" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: attachment.attachmentId,
      },
    });
    assert.equal(readBack.output.value, "snack-oracle");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("read operations remain allowed for another attachment while a writer lease is active", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-agent-read-"));
  await writeFile(join(cwd, "README.md"), "hello", "utf8");
  const runtime = await createExampleRuntime({
    cwd,
    approvalMode: { mode: "auto-approve" },
  });

  try {
    const session = await runtime.kernel.createSession();
    const writer = await runtime.kernel.attachWorkspaceAgent(session.id, "codex-primary");
    const observer = await runtime.kernel.attachWorkspaceAgent(session.id, "cursor-observer");
    await runtime.kernel.acquireWriteLease(session.id, writer.attachmentId, "primary editing");

    const explanation = await runtime.kernel.explainInvocation({
      operationId: "fs.read_text",
      input: { path: "README.md" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: observer.agentId,
        attachmentId: observer.attachmentId,
        targets: { filesystemPaths: [join(cwd, "README.md")] },
      },
    });
    assert.equal(explanation.concurrency.allowed, true);
    assert.match(explanation.concurrency.reason, /single-writer-multi-reader/);

    const read = await runtime.kernel.invoke({
      operationId: "fs.read_text",
      input: { path: "README.md" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: observer.agentId,
        attachmentId: observer.attachmentId,
        targets: { filesystemPaths: [join(cwd, "README.md")] },
      },
    });
    assert.equal(read.output.text, "hello");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("example runtime rebases policy path scopes to the actual workspace root", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-agent-policy-"));
  const runtime = await createExampleRuntime({
    cwd,
    approvalMode: { mode: "auto-approve" },
  });

  try {
    const explanation = runtime.kernel.explainPolicy("fs.read_text", "codex-primary", {
      paths: [join(cwd, "README.md")],
    });
    assert.equal(explanation.evaluation.decision, "allow");
    assert.ok(explanation.evaluation.matchedRuleIds.includes("fs-read"));
    assert.equal(explanation.matchedRules[0]?.pathPatterns?.[0], `${cwd}/*`);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("cli derives file targets for data.json_query explanations", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-agent-json-"));

  try {
    await writeFile(join(cwd, "sample.json"), JSON.stringify({ mood: { snack: "chips" } }), "utf8");
    const created = await execFileAsync(
      "node",
      [cliPath, "session", "create", "--attach", "codex-primary", "--approval-mode", "auto-approve"],
      { cwd },
    );
    const creation = JSON.parse(created.stdout);

    const explained = await execFileAsync(
      "node",
      [
        cliPath,
        "operation",
        "explain",
        "--session",
        creation.sessionId,
        "--agent",
        "codex-primary",
        "--attachment",
        creation.attachmentId,
        "--operation",
        "data.json_query",
        "--input",
        "{\"filePath\":\"sample.json\",\"path\":\"mood.snack\"}",
        "--approval-mode",
        "auto-approve",
      ],
      { cwd },
    );
    const explanation = JSON.parse(explained.stdout);
    assert.equal(explanation.policy.evaluation.decision, "allow");
    assert.ok(explanation.policy.evaluation.matchedRuleIds.includes("data-read"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
