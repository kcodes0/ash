import type { WorkspaceDefinition } from "../models/workspace.js";

export const exampleWorkspace: WorkspaceDefinition = {
  id: "ash-demo",
  name: "ash demo workspace",
  root: "/workspace/project",
  stateRoot: "/workspace/.ash",
  approval: {
    mode: "recorded-override",
    fallbackMode: "interactive-terminal",
    operatorLabel: "local-operator",
  },
  isolation: {
    mode: "workspace-only-local",
    allowedEnvKeys: ["HOME", "LANG", "LC_ALL", "TERM", "TZ", "TMPDIR", "TMP", "TEMP"],
    allowShell: true,
    shellExecutable: "sh",
  },
  environment: {
    NODE_ENV: "development",
  },
  policy: {
    defaults: [
      {
        id: "fs-read",
        description: "Allow read-only filesystem access inside the workspace",
        effect: "allow",
        capabilityPatterns: ["filesystem.read"],
        pathPatterns: ["/workspace/project/*"],
        priority: 100,
      },
      {
        id: "session-read-write",
        description: "Allow session state access",
        effect: "allow",
        capabilityPatterns: ["session.*"],
        priority: 95,
      },
      {
        id: "data-read",
        description: "Allow structured data reads inside the workspace",
        effect: "allow",
        capabilityPatterns: ["data.json.read"],
        pathPatterns: ["/workspace/project/*"],
        priority: 92,
      },
      {
        id: "sqlite-local",
        description: "Allow session-local SQLite operations",
        effect: "allow",
        capabilityPatterns: ["database.sqlite"],
        priority: 90,
      },
      {
        id: "http-get",
        description: "Allow HTTP GET to any domain",
        effect: "allow",
        capabilityPatterns: ["network.http"],
        httpMethods: ["GET"],
        domainPatterns: ["*"],
        priority: 80,
      },
      {
        id: "shell-approval",
        description: "Require approval for process execution",
        effect: "require_approval",
        capabilityPatterns: ["process.*"],
        priority: 70,
      },
      {
        id: "fs-write-approval",
        description: "Require approval for filesystem writes",
        effect: "require_approval",
        capabilityPatterns: ["filesystem.write"],
        pathPatterns: ["/workspace/project/*"],
        priority: 68,
      },
      {
        id: "http-write-approval",
        description: "Require approval for mutating HTTP requests",
        effect: "require_approval",
        capabilityPatterns: ["network.http"],
        httpMethods: ["POST", "PUT", "PATCH", "DELETE"],
        domainPatterns: ["*"],
        priority: 60,
      },
    ],
    approval: {
      defaults: [
        {
          id: "session-kv-auto-approve",
          description: "Auto-approve session-local mutations",
          effect: "allow",
          capabilityPatterns: ["session.*", "database.sqlite"],
          priority: 100,
        },
      ],
    },
    agentOverrides: [
      {
        agentId: "readonly-reviewer",
        rules: [
          {
            id: "reviewer-deny-write",
            description: "Deny process execution for reviewer agent",
            effect: "deny",
            capabilityPatterns: ["process.*", "filesystem.write"],
            priority: 200,
          },
        ],
      },
    ],
  },
  skills: [
    {
      id: "repo-map",
      description: "Workspace architecture map",
      path: ".ash/skills/repo-map.md",
      lazy: true,
    },
  ],
  services: [
    {
      id: "github",
      baseUrl: "https://api.github.com",
      allowedMethods: ["GET", "POST"],
      authRef: "secrets.github_token",
    },
  ],
  agents: [
    {
      id: "codex-primary",
      adapter: "codex",
      displayName: "Codex primary",
      policyProfile: "developer",
    },
    {
      id: "readonly-reviewer",
      adapter: "claude-code",
      displayName: "Readonly reviewer",
      policyProfile: "reviewer",
    },
    {
      id: "cursor-observer",
      adapter: "cursor",
      displayName: "Cursor observer",
      policyProfile: "observer",
    },
  ],
  extensions: [
    {
      id: "core.webhooks",
      path: ".ash/extensions/core.webhooks",
      enabled: true,
    },
  ],
};
