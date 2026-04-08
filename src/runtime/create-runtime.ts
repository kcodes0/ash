import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { claudeCodeAdapter } from "../adapters/claude-code-adapter.js";
import { codexAdapter } from "../adapters/codex-adapter.js";
import { cursorAdapter } from "../adapters/cursor-adapter.js";
import { exampleWorkspace } from "../examples/example-workspace.js";
import {
  createHttpFetchOperation,
  createJsonQueryOperation,
  createKvGetOperation,
  createKvSetOperation,
  createReadTextOperation,
  createShellExecOperation,
  createSqliteQueryOperation,
  createWriteTextOperation,
} from "../kernel/builtins.js";
import { AshKernel } from "../kernel/kernel.js";
import type { WorkspaceDefinition } from "../models/workspace.js";
import { FileSessionStore } from "../session/file-session-store.js";
import { validateWorkspaceDefinition } from "../validation/workspace.js";

function rebasePolicyPathPatterns(
  workspace: WorkspaceDefinition,
  fromRoot: string,
  toRoot: string,
): WorkspaceDefinition["policy"] {
  const rebase = (pattern: string): string =>
    pattern.startsWith(fromRoot) ? `${toRoot}${pattern.slice(fromRoot.length)}` : pattern;

  return {
    ...workspace.policy,
    defaults: workspace.policy.defaults.map((rule) => ({
      ...rule,
      ...(rule.pathPatterns ? { pathPatterns: rule.pathPatterns.map(rebase) } : {}),
    })),
    ...(workspace.policy.agentOverrides
      ? {
          agentOverrides: workspace.policy.agentOverrides.map((override) => ({
            ...override,
            rules: override.rules.map((rule) => ({
              ...rule,
              ...(rule.pathPatterns ? { pathPatterns: rule.pathPatterns.map(rebase) } : {}),
            })),
          })),
        }
      : {}),
  };
}

export interface RuntimeEnvironment {
  workspace: WorkspaceDefinition;
  sessionStore: FileSessionStore;
  kernel: AshKernel;
}

export interface ExampleRuntimeOptions {
  cwd?: string;
  approvalMode?: WorkspaceDefinition["approval"];
  isolation?: WorkspaceDefinition["isolation"];
  stateRoot?: string;
}

export async function createRuntime(
  workspace: WorkspaceDefinition,
): Promise<RuntimeEnvironment> {
  validateWorkspaceDefinition(workspace);
  await mkdir(workspace.stateRoot, { recursive: true });

  const sessionStore = new FileSessionStore(workspace.stateRoot);
  const kernel = new AshKernel(workspace, sessionStore);

  kernel.registerOperation(createShellExecOperation(workspace.root));
  kernel.registerOperation(createReadTextOperation(workspace.root));
  kernel.registerOperation(createWriteTextOperation(workspace.root));
  kernel.registerOperation(createJsonQueryOperation(workspace.root));
  kernel.registerOperation(createHttpFetchOperation());
  kernel.registerOperation(createSqliteQueryOperation(sessionStore));
  kernel.registerOperation(createKvGetOperation(sessionStore));
  kernel.registerOperation(createKvSetOperation(sessionStore));
  kernel.registerAdapter(codexAdapter);
  kernel.registerAdapter(claudeCodeAdapter);
  kernel.registerAdapter(cursorAdapter);

  return {
    workspace,
    sessionStore,
    kernel,
  };
}

export async function createExampleRuntime(
  cwdOrOptions: string | ExampleRuntimeOptions = process.cwd(),
): Promise<RuntimeEnvironment> {
  const options =
    typeof cwdOrOptions === "string"
      ? { cwd: cwdOrOptions }
      : cwdOrOptions;
  const cwd = options.cwd ?? process.cwd();
  const workspace = {
    ...exampleWorkspace,
    root: cwd,
    stateRoot: options.stateRoot ?? join(cwd, ".ash-state"),
    policy: rebasePolicyPathPatterns(exampleWorkspace, exampleWorkspace.root, cwd),
    ...(options.approvalMode ? { approval: options.approvalMode } : {}),
    ...(options.isolation ? { isolation: options.isolation } : {}),
  };

  return createRuntime(workspace);
}
