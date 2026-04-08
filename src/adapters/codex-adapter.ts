import type { AgentAdapter, AdapterAgentView, AdapterProjection, AdapterWorkspaceView } from "./types.js";
import { artifact, bootstrap, capability, concept, diagnostics, warning } from "./shared.js";
import { flattenProjection, validateProjectionArtifacts } from "./types.js";

function buildProjection(workspace: AdapterWorkspaceView, agent: AdapterAgentView): AdapterProjection {
  const capabilities = [
    capability(
      "filesystem.read",
      "Read workspace files surfaced by ash",
      workspace.root,
      "read",
      "workspace",
    ),
    capability(
      "filesystem.write",
      "Write workspace files inside the workspace boundary",
      workspace.root,
      "write",
      "workspace",
    ),
    capability(
      "session.state",
      "Read and write session-local state and checkpoints",
      workspace.stateRoot,
      "read-write",
      "workspace",
    ),
    ...workspace.services.map((service: AdapterWorkspaceView["services"][number]) =>
      capability(
        `service.${service.id}`,
        `Invoke ${service.id} through ash-managed service proxies`,
        service.baseUrl,
        "external",
        "service",
      ),
    ),
  ];

  const warnings = [
    warning(
      "codex-no-sync",
      "info",
      "Generated artifacts are one-way projections and may be regenerated at any time.",
    ),
      ...(workspace.services.some((service: AdapterWorkspaceView["services"][number]) =>
        service.allowedMethods.some((method: string) => method !== "GET"),
      )
        ? [
          warning(
            "codex-service-writes",
            "warning",
            "Some service proxies allow mutating methods; ash policy still gates those operations.",
            "Treat the generated config as descriptive only.",
          ),
        ]
      : []),
  ];

  const concepts = [
    concept(
      "workspace.boundary",
      "Workspace boundary",
      "workspace",
      "projected",
      "Codex receives explicit workspace root and state root projections.",
      workspace.root,
    ),
    concept(
      "filesystem.capabilities",
      "Filesystem capabilities",
      "capability",
      "projected",
      "Read and write filesystem capabilities are projected as explicit ash capabilities.",
      "capabilities.json",
    ),
    concept(
      "session.state",
      "Session state",
      "session",
      "projected",
      "Session-local state is represented directly in the generated projection.",
      workspace.stateRoot,
    ),
    concept(
      "service.proxies",
      "Service proxies",
      "service",
      "degraded",
      "Service endpoints are projected, but auth and policy enforcement stay in ash rather than the target config.",
      "workspace.json",
    ),
    concept(
      "policy.enforcement",
      "Policy enforcement",
      "policy",
      "unsupported",
      "Codex artifacts can describe policy expectations, but they cannot enforce ash policy on their own.",
    ),
    concept(
      "approval.workflow",
      "Approval workflow",
      "policy",
      "unsupported",
      "Terminal approval and recorded override remain ash-managed and are not natively represented in the projection.",
    ),
    concept(
      "skills.discovery",
      "Skill discovery",
      "skill",
      "degraded",
      "Skills are enumerated in generated bootstrap files, but lazy loading still happens through ash.",
      "SYSTEM_PROMPT.md",
    ),
    concept(
      "extensions.lifecycle",
      "Extension lifecycle",
      "extension",
      "unsupported",
      "Codex projection does not model extension registration or lifecycle hooks; ash owns that behavior.",
    ),
  ];

  const environment = {
    ASH_ADAPTER: "codex",
    ASH_WORKSPACE_ID: workspace.id,
    ASH_WORKSPACE_ROOT: workspace.root,
    ASH_STATE_ROOT: workspace.stateRoot,
    ASH_AGENT_ID: agent.id,
    ASH_AGENT_DISPLAY_NAME: agent.displayName,
  };

  const artifacts = [
    artifact(
      "workspace.json",
      `${JSON.stringify(
        {
          workspaceId: workspace.id,
          name: workspace.name,
          root: workspace.root,
          stateRoot: workspace.stateRoot,
          agentId: agent.id,
          services: workspace.services,
          skills: workspace.skills,
        },
        null,
        2,
      )}\n`,
      "metadata",
      "Canonical workspace summary for bootstrap use",
    ),
    artifact(
      "capabilities.json",
      `${JSON.stringify(capabilities, null, 2)}\n`,
      "metadata",
      "Projected capability view for the hosted agent",
    ),
    artifact(
      "ENVIRONMENT.json",
      `${JSON.stringify(environment, null, 2)}\n`,
      "environment",
      "Environment variables that can be projected into a bootstrap shell",
    ),
    artifact(
      "SYSTEM_PROMPT.md",
      [
        "# ash Codex Projection",
        "",
        `Workspace: ${workspace.name}`,
        `Agent: ${agent.displayName}`,
        "",
        "ash is the source of truth for policy, capabilities, session state, and generated artifacts.",
        "Do not treat generated files as canonical.",
        "",
        "Bootstrap instructions:",
        "- Read workspace.json before making assumptions about the workspace.",
        "- Use capabilities.json to understand what ash may route or require approval for.",
        "- Generated artifacts are disposable and may be regenerated at any time.",
        "",
        "Workspace skills:",
    ...workspace.skills.map((skill: AdapterWorkspaceView["skills"][number]) => `- ${skill.id}: ${skill.description}`),
      ].join("\n"),
      "documentation",
      "Bootstrap instructions for Codex",
    ),
    artifact(
      "WARNINGS.md",
      warnings.length
        ? warnings.map((item) => `- [${item.severity}] ${item.code}: ${item.message}`).join("\n")
        : "No compatibility warnings.",
      "documentation",
      "Compatibility warnings for the generated bootstrap",
    ),
  ];

  validateProjectionArtifacts(artifacts);

  return {
    adapterId: "codex",
    workspaceId: workspace.id,
    agentId: agent.id,
    capabilities,
    artifacts,
    bootstrap: [
      bootstrap("Read workspace.json", "Inspect the generated workspace summary before making changes."),
      bootstrap("Treat ash as canonical", "Policy, approvals, and session state live in ash, not in generated files."),
    ],
    environment,
    warnings,
    diagnostics: diagnostics(
      "Codex projection generated with workspace, capability, environment, and bootstrap artifacts.",
      capabilities,
      artifacts,
      warnings,
      environment,
      ["Codex config remains a disposable bootstrap projection."],
      concepts,
    ),
  };
}

export const codexAdapter: AgentAdapter = {
  id: "codex",
  description: "Projects ash workspace state into Codex bootstrap artifacts",
  async describeProjection(workspace, agent) {
    return buildProjection(workspace, agent);
  },
  async project(workspace, agent) {
    return flattenProjection(await buildProjection(workspace, agent));
  },
};
