import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { createExampleRuntime } from "../dist/runtime/create-runtime.js";

const execFileAsync = promisify(execFile);
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(repoRoot, "dist", "cli.js");

test("kernel routes allowed operations, approvals, and structured primitives through session state", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-runtime-"));
  await writeFile(join(cwd, "sample.json"), JSON.stringify({ app: { name: "ash", version: 2 } }), "utf8");
  const runtime = await createExampleRuntime({
    cwd,
    approvalMode: { mode: "auto-approve", operatorLabel: "test-operator" },
  });

  try {
    const session = await runtime.kernel.createSession();
    const attachment = await runtime.kernel.attachWorkspaceAgent(session.id, "codex-primary");
    const writerLease = await runtime.kernel.acquireWriteLease(session.id, attachment.attachmentId, "kernel test writer");

    const read = await runtime.kernel.invoke({
      operationId: "fs.read_text",
      input: { path: "sample.json" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: attachment.attachmentId,
        targets: { filesystemPaths: [join(cwd, "sample.json")] },
      },
    });
    assert.equal(read.ok, true);

    const query = await runtime.kernel.invoke({
      operationId: "data.json_query",
      input: { filePath: "sample.json", path: "app.name" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: attachment.attachmentId,
      },
    });
    assert.equal(query.output.found, true);
    assert.equal(query.output.value, "ash");

    await runtime.kernel.invoke({
      operationId: "sqlite.query",
      input: {
        database: "scratch",
        mode: "run",
        sql: "create table if not exists events(id integer primary key, name text)",
      },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: attachment.attachmentId,
      },
    });

    const approved = await runtime.kernel.invoke({
      operationId: "shell.exec",
      input: { command: "pwd" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: attachment.attachmentId,
      },
    });
    assert.equal(approved.ok, true);
    assert.equal(approved.audit.approvalMode, "auto-approve");
    assert.equal(approved.audit.isolationMode, "workspace-only-local");

    const operationsLog = await readFile(
      join(runtime.workspace.stateRoot, "sessions", session.id, "operations.jsonl"),
      "utf8",
    );
    assert.match(operationsLog, /"operationId":"shell\.exec"/);
    assert.match(operationsLog, /"approvalMode":"auto-approve"/);

    const approvalsLog = await readFile(
      join(runtime.workspace.stateRoot, "sessions", session.id, "approvals.jsonl"),
      "utf8",
    );
    assert.match(approvalsLog, /"kind":"request"/);
    assert.match(approvalsLog, /"kind":"decision"/);

    const { stdout } = await execFileAsync(
      "node",
      ["--enable-source-maps", cliPath, "session", "inspect", "--session", session.id, "--approval-mode", "auto-approve"],
      { cwd },
    );
    const inspection = JSON.parse(stdout);
    assert.equal(inspection.inspection.activeAttachments.length, 1);
    assert.equal(inspection.isolation.modeId, "workspace-only-local");

    await runtime.kernel.releaseLease(session.id, writerLease.leaseId);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
