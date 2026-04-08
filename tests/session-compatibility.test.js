import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileSessionStore } from "../dist/session/file-session-store.js";

function workspace(stateRoot) {
  return {
    id: "ws-legacy",
    name: "legacy compatibility workspace",
    root: "/workspace/project",
    stateRoot,
    policy: { defaults: [] },
    skills: [],
    services: [],
    agents: [],
    extensions: [],
  };
}

test("legacy saveSession path preserves attachment state and inspection metadata", async () => {
  const stateRoot = await mkdtemp(join(tmpdir(), "ash-compat-"));
  const store = new FileSessionStore(stateRoot);

  try {
    const session = {
      id: "session-legacy",
      workspaceId: "ws-legacy",
      createdAt: "2026-04-07T00:00:00.000Z",
      updatedAt: "2026-04-07T00:00:00.000Z",
      status: "active",
      attachedAgents: [
        {
          agentId: "agent-a",
          adapterId: "codex",
          displayName: "Agent A",
          attachedAt: "2026-04-07T00:00:00.000Z",
        },
      ],
    };

    await store.initialize(workspace(stateRoot), session);
    await store.saveSession({
      ...session,
      updatedAt: "2026-04-07T00:05:00.000Z",
      attachedAgents: [
        ...session.attachedAgents,
        {
          agentId: "agent-b",
          adapterId: "claude-code",
          displayName: "Agent B",
          attachedAt: "2026-04-07T00:05:00.000Z",
        },
      ],
    });

    const loaded = await store.loadSession(session.id);
    assert.equal(loaded.attachedAgents.length, 2);
    assert.equal(loaded.attachments?.length, 2);

    const inspection = await store.inspectSession(session.id);
    assert.equal(inspection.summary.attachmentCount, 2);
    assert.equal(inspection.workspace.capturedAt, "2026-04-07T00:00:00.000Z");

    const sessionJson = JSON.parse(await readFile(inspection.paths.sessionJson, "utf8"));
    assert.equal(sessionJson.summary.attachmentCount, 2);
    assert.equal(sessionJson.activeAttachmentIds.length, 2);
  } finally {
    await rm(stateRoot, { recursive: true, force: true });
  }
});
