import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileSessionStore } from "../dist/session/file-session-store.js";

function workspace(stateRoot) {
  return {
    id: "ws-lineage",
    name: "lineage workspace",
    root: "/workspace/project",
    stateRoot,
    policy: { defaults: [] },
    skills: [],
    services: [],
    agents: [],
    extensions: [],
  };
}

test("lineage and generated artifacts are durably recorded", async () => {
  const stateRoot = await mkdtemp(join(tmpdir(), "ash-lineage-"));
  const store = new FileSessionStore(stateRoot);

  try {
    const created = await store.createSession(workspace(stateRoot));
    await store.recordLineage(created.id, {
      sessionId: created.id,
      workspaceId: "ws-lineage",
      kind: "note",
      at: "2026-04-07T00:10:00.000Z",
      actor: { kind: "system", id: "ash" },
      message: "checkpoint",
      data: { note: true },
    });
    await store.writeGeneratedFiles(created.id, "codex", [
      { path: "CLAUDE.md", content: "generated" },
    ]);

    const inspection = await store.inspectSession(created.id);
    assert.equal(inspection.lineage.at(-1)?.kind, "artifact.generated");
    const lineageJsonl = await readFile(inspection.paths.lineageJsonl, "utf8");
    assert.match(lineageJsonl, /"kind":"artifact\.generated"/);
    assert.ok(inspection.paths.generatedDir.endsWith("/generated"));
  } finally {
    await rm(stateRoot, { recursive: true, force: true });
  }
});
