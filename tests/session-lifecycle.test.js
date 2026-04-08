import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileSessionStore } from "../dist/session/file-session-store.js";

function workspace(stateRoot) {
  return {
    id: "ws-1",
    name: "session test workspace",
    root: "/workspace/project",
    stateRoot,
    policy: { defaults: [] },
    skills: [],
    services: [],
    agents: [],
    extensions: [],
  };
}

test("session store creates, resumes, attaches, detaches, and inspects sessions", async () => {
  const stateRoot = await mkdtemp(join(tmpdir(), "ash-session-"));
  const store = new FileSessionStore(stateRoot);

  try {
    const created = await store.createSession(workspace(stateRoot));
    const firstAttachment = await store.attachAgent(created.id, {
      agentId: "agent-a",
      adapterId: "codex",
      displayName: "Agent A",
    });

    const resumed = await store.resumeSession(created.id);
    assert.equal(resumed.session.status, "active");
    assert.equal(resumed.activeAttachments.length, 1);
    assert.equal(resumed.lineage.at(-1)?.kind, "session.resumed");

    const detached = await store.detachAgent(created.id, {
      attachmentId: firstAttachment.attachmentId,
      reason: "handoff",
    });
    assert.equal(detached.status, "detached");

    const inspection = await store.inspectSession(created.id);
    assert.equal(inspection.attachments.length, 1);
    assert.equal(inspection.activeAttachments.length, 0);
    assert.equal(inspection.summary.attachmentCount, 1);
    assert.equal(inspection.summary.activeAttachmentCount, 0);
    assert.equal(inspection.lineage.at(-1)?.kind, "agent.detached");
    assert.ok(inspection.paths.sessionJson.endsWith("/session.json"));
    assert.ok(inspection.paths.lineageJsonl.endsWith("/lineage.jsonl"));

    const rawAttachments = JSON.parse(await readFile(inspection.paths.attachmentsJson, "utf8"));
    assert.equal(rawAttachments[0].attachmentId, firstAttachment.attachmentId);
    assert.equal(rawAttachments[0].status, "detached");
  } finally {
    await rm(stateRoot, { recursive: true, force: true });
  }
});
