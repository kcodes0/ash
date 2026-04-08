import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRuntime } from "../dist/runtime/create-runtime.js";
import { exampleWorkspace } from "../dist/examples/example-workspace.js";

test("truthful workflow: approval, isolation, contention, resume, and projection regeneration", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ash-scenario-"));
  await writeFile(join(cwd, "README.md"), "# ash scenario\n", "utf8");

  const workspace = {
    ...exampleWorkspace,
    root: cwd,
    stateRoot: join(cwd, ".ash-state"),
    approval: {
      mode: "auto-approve",
      operatorLabel: "scenario-operator",
    },
    isolation: {
      mode: "workspace-only-local",
      allowedEnvKeys: ["HOME", "TERM"],
      allowShell: true,
      shellExecutable: "sh",
    },
  };
  const runtime = await createRuntime(workspace);

  try {
    const session = await runtime.kernel.createSession();
    const primary = await runtime.kernel.attachWorkspaceAgent(session.id, "codex-primary");
    const initial = await runtime.kernel.describeSession(session.id);
    assert.equal(initial.isolation.modeId, "workspace-only-local");

    const writerLease = await runtime.kernel.acquireWriteLease(session.id, primary.attachmentId, "primary edits files");
    const writeExplanation = await runtime.kernel.explainInvocation({
      operationId: "fs.write_text",
      input: { path: "story.txt", text: "hello from ash", overwrite: true },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: primary.attachmentId,
        targets: { filesystemPaths: [join(cwd, "story.txt")] },
      },
    });
    assert.equal(writeExplanation.finalDecision, "require_approval");
    assert.equal(writeExplanation.concurrency.allowed, true);

    await runtime.kernel.invoke({
      operationId: "fs.write_text",
      input: { path: "story.txt", text: "hello from ash", overwrite: true },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: primary.attachmentId,
        targets: { filesystemPaths: [join(cwd, "story.txt")] },
      },
    });

    const approvedProcess = await runtime.kernel.invoke({
      operationId: "shell.exec",
      input: { command: "pwd" },
      context: {
        workspaceId: runtime.workspace.id,
        sessionId: session.id,
        agentId: "codex-primary",
        attachmentId: primary.attachmentId,
      },
    });
    assert.equal(approvedProcess.audit.approvalMode, "auto-approve");
    assert.equal(approvedProcess.audit.isolationMode, "workspace-only-local");

    const observer = await runtime.kernel.attachWorkspaceAgent(session.id, "cursor-observer");
    const midInspection = await runtime.kernel.describeSession(session.id);
    assert.equal(midInspection.inspection.activeAttachments.length, 2);
    assert.equal(midInspection.inspection.concurrency.activeWriterLease?.leaseId, writerLease.leaseId);

    await assert.rejects(
      () =>
        runtime.kernel.invoke({
          operationId: "fs.write_text",
          input: { path: "blocked.txt", text: "nope", overwrite: true },
          context: {
            workspaceId: runtime.workspace.id,
            sessionId: session.id,
            agentId: "cursor-observer",
            attachmentId: observer.attachmentId,
            targets: { filesystemPaths: [join(cwd, "blocked.txt")] },
          },
        }),
      /Denied by concurrency policy/,
    );

    const afterConflict = await runtime.kernel.describeSession(session.id);
    assert.ok(afterConflict.inspection.contentions.length >= 1);

    await runtime.kernel.releaseLease(session.id, writerLease.leaseId);
    await runtime.kernel.detachAttachment(session.id, primary.attachmentId, "handoff");
    await runtime.kernel.resumeSession(session.id);

    await runtime.kernel.projectAgent(session.id, "cursor-observer");
    const firstProjection = await readFile(
      join(runtime.workspace.stateRoot, "sessions", session.id, "generated", "cursor", ".cursor", "rules", "ash.md"),
      "utf8",
    );

    runtime.workspace.skills.push({
      id: "new-skill",
      description: "Added during scenario",
      path: ".ash/skills/new-skill.md",
      lazy: true,
    });
    await runtime.kernel.projectAgent(session.id, "cursor-observer");
    const secondProjection = await readFile(
      join(runtime.workspace.stateRoot, "sessions", session.id, "generated", "cursor", ".cursor", "rules", "ash.md"),
      "utf8",
    );

    assert.notEqual(firstProjection, secondProjection);
    assert.match(secondProjection, /new-skill/);

    const finalInspection = await runtime.kernel.describeSession(session.id);
    assert.ok(finalInspection.inspection.generatedArtifacts.cursor.files.length > 0);
    assert.ok(finalInspection.inspection.approvals.length >= 2);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
