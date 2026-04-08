import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileSessionStore } from "../dist/session/file-session-store.js";

function workspace(stateRoot) {
  return {
    id: "ws-concurrency",
    name: "concurrency workspace",
    root: "/workspace/project",
    stateRoot,
    policy: { defaults: [] },
    skills: [],
    services: [],
    agents: [],
    extensions: [],
  };
}

const agentA = { kind: "agent", id: "agent-a", agentId: "agent-a", attachmentId: "attachment-a" };
const agentB = { kind: "agent", id: "agent-b", agentId: "agent-b", attachmentId: "attachment-b" };
const agentC = { kind: "agent", id: "agent-c", agentId: "agent-c", attachmentId: "attachment-c" };

test("reader leases can coexist and writer contention is logged durably", async () => {
  const stateRoot = await mkdtemp(join(tmpdir(), "ash-concurrency-"));
  const store = new FileSessionStore(stateRoot);

  try {
    const session = await store.createSession(workspace(stateRoot));
    const readA = await store.acquireReadLease(session.id, agentA, "agent-a inspection");
    const readB = await store.acquireReadLease(session.id, agentB, "agent-b inspection");

    const inspection = await store.inspectSession(session.id);
    assert.equal(inspection.concurrency.activeReaderLeases.length, 2);
    assert.equal(inspection.concurrency.state.mode, "single-writer-multi-reader");

    await assert.rejects(
      () => store.acquireWriteLease(session.id, agentC, "agent-c wants to write"),
      /Lease contention/,
    );

    const afterContention = await store.inspectSession(session.id);
    assert.equal(afterContention.contentions.length, 1);
    assert.equal(afterContention.summary.contentionCount, 1);
    assert.equal(afterContention.lineage.at(-1)?.kind, "concurrency.contention");

    await store.releaseLease(session.id, readA.leaseId, agentA);
    await store.releaseLease(session.id, readB.leaseId, agentB);

    const writeLease = await store.acquireWriteLease(session.id, agentC, "agent-c write pass");
    const duringWrite = await store.inspectSession(session.id);
    assert.equal(duringWrite.concurrency.activeWriterLease?.leaseId, writeLease.leaseId);

    await store.writeKv(session.id, { phase: "writer-held" }, writeLease.leaseId);
    await store.releaseLease(session.id, writeLease.leaseId, agentC);

    const recovered = await store.inspectSession(session.id);
    assert.equal(recovered.concurrency.activeWriterLease, undefined);
    assert.equal(recovered.concurrency.activeReaderLeases.length, 0);
    assert.equal(JSON.parse(await readFile(recovered.paths.kvJson, "utf8")).phase, "writer-held");
  } finally {
    await rm(stateRoot, { recursive: true, force: true });
  }
});

test("write operations require an explicit matching lease when one is held", async () => {
  const stateRoot = await mkdtemp(join(tmpdir(), "ash-write-lease-"));
  const store = new FileSessionStore(stateRoot);

  try {
    const session = await store.createSession(workspace(stateRoot));
    const writer = await store.acquireWriteLease(session.id, agentA, "agent-a owns the writer");

    await store.writeGeneratedFiles(
      session.id,
      "codex",
      [{ path: "generated.txt", content: "x" }],
    );

    const inspection = await store.inspectSession(session.id);
    assert.equal(inspection.concurrency.activeWriterLease?.leaseId, writer.leaseId);
    assert.ok(inspection.generatedArtifacts.codex.files.includes("generated.txt"));

    await store.releaseLease(session.id, writer.leaseId, agentA);
    const afterRelease = await store.inspectSession(session.id);
    assert.ok(afterRelease.lineage.some((event) => event.kind === "artifact.generated"));
  } finally {
    await rm(stateRoot, { recursive: true, force: true });
  }
});
