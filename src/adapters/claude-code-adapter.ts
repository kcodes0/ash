import type { AgentAdapter, AdapterAgentView, AdapterProjection, AdapterWorkspaceView } from "./types.js";
import { artifact, bootstrap, capability, concept, diagnostics, warning } from "./shared.js";
import { flattenProjection, validateProjectionArtifacts } from "./types.js";

function buildProjection(
  workspace: AdapterWorkspaceView,
  agent: AdapterAgentView,
): AdapterProjection {
  const capabilities = [
    capability("filesystem.read", "Read workspace files projected by ash", workspace.root, "read", "workspace"),
    capability("filesystem.write", "Write workspace files projected by ash", workspace.root, "write", "workspace"),
    capability(
      "session.state",
      "Read and write session-local state and checkpoints",
      workspace.stateRoot,
      "read-write",
      "workspace",
    ),
    ...workspace.extensions
      .filter((extension) => extension.enabled)
      .map((extension: AdapterWorkspaceView["extensions"][number]) =>
        capability(
          `extension.${extension.id}`,
          `Loaded ash extension ${extension.id}`,
          extension.path,
          "external",
          "workspace",
        ),
      ),
  ];

  const environment = {
    ASH_ADAPTER: "claude-code",
    ASH_WORKSPACE_ID: workspace.id,
    ASH_WORKSPACE_ROOT: workspace.root,
    ASH_STATE_ROOT: workspace.stateRoot,
    ASH_AGENT_ID: agent.id,
    ASH_AGENT_DISPLAY_NAME: agent.displayName,
    CLAUDE_CODE_PROJECT: workspace.name,
  };

  const warnings = [
    warning(
      "claude-rules-descriptive",
      "info",
      "Generated markdown rules are descriptive projections; ash remains the source of truth for policy.",
    ),
    ...(workspace.extensions.length
      ? [
          warning(
            "claude-extension-projection",
            "warning",
            "Enabled extensions are listed for visibility, but their lifecycle is managed by ash.",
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
      "Claude Code gets an explicit workspace and state root projection.",
      workspace.root,
    ),
    concept(
      "filesystem.capabilities",
      "Filesystem capabilities",
      "capability",
      "projected",
      "Filesystem read and write capabilities are spelled out in the generated projection.",
      "capabilities.json",
    ),
    concept(
      "session.state",
      "Session state",
      "session",
      "projected",
      "Session state is directly represented as ash-owned state, not inferred by the agent.",
      workspace.stateRoot,
    ),
    concept(
      "service.proxies",
      "Service proxies",
      "service",
      "degraded",
      "Service information is listed for visibility, but target bootstrap does not encode ash policy or auth semantics.",
      "CLAUDE.md",
    ),
    concept(
      "policy.enforcement",
      "Policy enforcement",
      "policy",
      "unsupported",
      "Claude Code markdown rules can describe policy expectations, but they cannot enforce ash policy themselves.",
    ),
    concept(
      "approval.workflow",
      "Approval workflow",
      "policy",
      "unsupported",
      "Approval routing stays in ash; the generated projection only tells the agent to respect it.",
    ),
    concept(
      "extensions.lifecycle",
      "Extension lifecycle",
      "extension",
      "degraded",
      "Enabled extensions are listed, but lifecycle and registration remain ash-owned and not target-native.",
      "workspace.json",
    ),
    concept(
      "skills.discovery",
      "Skill discovery",
      "skill",
      "unsupported",
      "This projection does not emit a native skill-loading mechanism; skills remain discoverable through ash.",
    ),
  ];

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
          policyProfile: agent.policyProfile ?? "default",
          extensions: workspace.extensions,
        },
        null,
        2,
      )}\n`,
      "metadata",
      "Canonical workspace summary for Claude Code bootstrap",
    ),
    artifact(
      "capabilities.json",
      `${JSON.stringify(capabilities, null, 2)}\n`,
      "metadata",
      "Projected capability view for Claude Code",
    ),
    artifact(
      "ENVIRONMENT.json",
      `${JSON.stringify(environment, null, 2)}\n`,
      "environment",
      "Environment projection for a Claude Code bootstrap shell",
    ),
    artifact(
      "CLAUDE.md",
      [
        "# ash Claude Code Projection",
        "",
        `Workspace: ${workspace.name}`,
        `Agent: ${agent.displayName}`,
        "",
        "ash owns the canonical workspace config, policy, approvals, and session history.",
        "Generated files are disposable and should not be edited as source of truth.",
        "",
        "Bootstrap instructions:",
        "- Read workspace.json to understand the workspace boundary and active agent identity.",
        "- Consult capabilities.json before assuming any filesystem, network, or extension access.",
        "- Use ash-projected environment variables when wiring shell bootstrap scripts.",
        "",
        "Services:",
        ...workspace.services.map(
          (service: AdapterWorkspaceView["services"][number]) =>
            `- ${service.id}: ${service.baseUrl} [${service.allowedMethods.join(", ")}]`,
        ),
      ].join("\n"),
      "documentation",
      "Bootstrap instructions for Claude Code",
    ),
    artifact(
      "WARNINGS.md",
      warnings.length
        ? warnings.map((item) => `- [${item.severity}] ${item.code}: ${item.message}`).join("\n")
        : "No compatibility warnings.",
      "documentation",
      "Compatibility warnings for Claude Code bootstrap",
    ),
  ];

  validateProjectionArtifacts(artifacts);

  return {
    adapterId: "claude-code",
    workspaceId: workspace.id,
    agentId: agent.id,
    capabilities,
    artifacts,
    bootstrap: [
      bootstrap("Read workspace.json", "Treat workspace.json as the canonical bootstrap source."),
      bootstrap(
        "Respect ash policy",
        "Policy, approvals, and generated projections are managed by ash and should not be rewritten by the agent.",
      ),
    ],
    environment,
    warnings,
    diagnostics: diagnostics(
      "Claude Code projection generated with capability, environment, and rule artifacts.",
      capabilities,
      artifacts,
      warnings,
      environment,
      ["Claude Code projection is one-way and disposable."],
      concepts,
    ),
  };
}

export const claudeCodeAdapter: AgentAdapter = {
  id: "claude-code",
  description: "Projects ash workspace state into Claude Code bootstrap artifacts",
  async describeProjection(workspace, agent) {
    return buildProjection(workspace, agent);
  },
  async project(workspace, agent) {
    return flattenProjection(await buildProjection(workspace, agent));
  },
};
