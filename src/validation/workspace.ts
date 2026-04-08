import type { WorkspaceDefinition } from "../models/workspace.js";
import { assertCondition } from "../util/errors.js";

export function validateWorkspaceDefinition(workspace: WorkspaceDefinition): void {
  assertCondition(workspace.id.length > 0, "Workspace id is required", "ERR_WORKSPACE_ID");
  assertCondition(workspace.name.length > 0, "Workspace name is required", "ERR_WORKSPACE_NAME");
  assertCondition(workspace.root.length > 0, "Workspace root is required", "ERR_WORKSPACE_ROOT");
  assertCondition(
    workspace.stateRoot.length > 0,
    "Workspace stateRoot is required",
    "ERR_WORKSPACE_STATE_ROOT",
  );

  const agentIds = new Set<string>();
  for (const agent of workspace.agents) {
    assertCondition(agent.id.length > 0, "Workspace agent id is required", "ERR_WORKSPACE_AGENT_ID");
    assertCondition(!agentIds.has(agent.id), `Duplicate workspace agent id: ${agent.id}`, "ERR_WORKSPACE_AGENT_DUPLICATE");
    agentIds.add(agent.id);
  }

  const extensionIds = new Set<string>();
  for (const extension of workspace.extensions) {
    assertCondition(
      !extensionIds.has(extension.id),
      `Duplicate extension id: ${extension.id}`,
      "ERR_WORKSPACE_EXTENSION_DUPLICATE",
    );
    extensionIds.add(extension.id);
  }
}
