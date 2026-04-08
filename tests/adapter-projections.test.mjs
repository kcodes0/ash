import assert from "node:assert/strict";
import test from "node:test";

import { exampleWorkspace } from "../dist/examples/example-workspace.js";
import { codexAdapter } from "../dist/adapters/codex-adapter.js";
import { claudeCodeAdapter } from "../dist/adapters/claude-code-adapter.js";
import { cursorAdapter } from "../dist/adapters/cursor-adapter.js";
import { validateProjectionArtifacts } from "../dist/adapters/types.js";

const adapters = [codexAdapter, claudeCodeAdapter, cursorAdapter];

function workspace() {
  return {
    ...exampleWorkspace,
    root: "/workspace/project",
    stateRoot: "/workspace/.ash",
  };
}

test("adapters expose rich one-way projection metadata", async () => {
  const currentWorkspace = workspace();
  const agent = currentWorkspace.agents[0];
  assert.ok(agent, "example workspace must define a primary agent");

  for (const adapter of adapters) {
    const projection = await adapter.describeProjection(currentWorkspace, agent);

    assert.equal(projection.adapterId, adapter.id);
    assert.equal(projection.workspaceId, currentWorkspace.id);
    assert.equal(projection.agentId, agent.id);
    assert.ok(projection.capabilities.length > 0);
    assert.ok(projection.artifacts.length > 0);
    assert.ok(projection.bootstrap.length > 0);
    assert.ok(Object.keys(projection.environment).includes("ASH_WORKSPACE_ID"));
    assert.equal(projection.diagnostics.artifactCount, projection.artifacts.length);
    assert.equal(projection.diagnostics.capabilityCount, projection.capabilities.length);
    assert.equal(projection.diagnostics.warningCount, projection.warnings.length);
    assert.equal(
      projection.diagnostics.projectedConceptCount +
        projection.diagnostics.degradedConceptCount +
        projection.diagnostics.unsupportedConceptCount,
      projection.diagnostics.concepts.length,
    );
    assert.ok(projection.diagnostics.concepts.length > 0);
    assert.ok(
      projection.diagnostics.concepts.some((concept) => concept.fidelity === "projected"),
      `expected at least one projected concept for ${adapter.id}`,
    );
    assert.ok(
      projection.diagnostics.concepts.some((concept) => concept.fidelity !== "projected"),
      `expected at least one non-clean concept for ${adapter.id}`,
    );
    for (const concept of projection.diagnostics.concepts) {
      assert.ok(concept.reason.length > 0, `concept reason should not be empty: ${concept.id}`);
      assert.ok(concept.label.length > 0, `concept label should not be empty: ${concept.id}`);
    }

    for (const artifact of projection.artifacts) {
      assert.ok(artifact.disposable, `artifact should be disposable: ${artifact.path}`);
      assert.ok(!artifact.path.startsWith("/"), `artifact path must be relative: ${artifact.path}`);
      assert.ok(!artifact.path.includes(".."), `artifact path must not escape root: ${artifact.path}`);
    }

    validateProjectionArtifacts(projection.artifacts);
  }
});

test("project() flattens the richer projection without changing generated files", async () => {
  const currentWorkspace = workspace();
  const agent = currentWorkspace.agents[0];
  assert.ok(agent, "example workspace must define a primary agent");

  for (const adapter of adapters) {
    const projection = await adapter.describeProjection(currentWorkspace, agent);
    const files = await adapter.project(currentWorkspace, agent);

    assert.deepEqual(
      files,
      projection.artifacts.map((artifact) => ({
        path: artifact.path,
        content: artifact.content,
      })),
      `project() should flatten describeProjection() for ${adapter.id}`,
    );
  }
});

test("cursor projection includes rules, environment, and explicit compatibility warnings", async () => {
  const currentWorkspace = workspace();
  const agent = currentWorkspace.agents[0];
  assert.ok(agent, "example workspace must define a primary agent");

  const projection = await cursorAdapter.describeProjection(currentWorkspace, agent);

  assert.ok(projection.artifacts.some((artifact) => artifact.path === ".cursor/rules/ash.md"));
  assert.ok(projection.artifacts.some((artifact) => artifact.path === ".cursor/ash/environment.json"));
  assert.ok(projection.warnings.some((warning) => warning.code === "cursor-rules-not-policy"));
  assert.equal(projection.environment.ASH_ADAPTER, "cursor");
});
