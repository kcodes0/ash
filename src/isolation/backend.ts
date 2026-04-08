import { relative, resolve } from "node:path";
import { IsolationError } from "./errors.js";
import type {
  IsolationBackend,
  IsolationExplanation,
  IsolationProcessSpec,
  IsolationRequest,
  WorkspaceOnlyLocalIsolationOptions,
} from "./types.js";

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === "" || (!rel.startsWith("..") && !rel.includes(`..${"/"}`));
}

function summarizeEnvironmentKeys(environment: Record<string, string>): string[] {
  return Object.keys(environment).sort();
}

function narrowEnvironment(
  baseEnvironment: Record<string, string>,
  allowedKeys: string[] | undefined,
  injected: Record<string, string>,
): {
  environment: Record<string, string>;
  forwardedKeys: string[];
  blockedKeys: string[];
} {
  const permit = new Set((allowedKeys ?? []).concat(["PATH"]));
  const environment: Record<string, string> = { ...injected };
  const forwardedKeys: string[] = [];
  const blockedKeys: string[] = [];

  for (const [key, value] of Object.entries(baseEnvironment)) {
    if (permit.has(key)) {
      environment[key] = value;
      forwardedKeys.push(key);
    } else {
      blockedKeys.push(key);
    }
  }

  return {
    environment,
    forwardedKeys: forwardedKeys.sort(),
    blockedKeys: blockedKeys.sort(),
  };
}

function buildBaseExplanation(
  backendId: string,
  modeId: IsolationBackend["modeId"],
  request: IsolationRequest,
  cwd: string,
  shellAllowed: boolean,
  shellReason: string,
  environmentPolicy: IsolationExplanation["effective"]["environmentPolicy"],
  environment: Record<string, string>,
  reason: string,
  decision: IsolationExplanation["decision"],
  guarantees: IsolationExplanation["guarantees"],
  limitations: IsolationExplanation["limitations"],
  enforced: IsolationExplanation["enforced"],
): IsolationExplanation {
  return {
    backendId,
    modeId,
    decision,
    reason,
    requested: {
      workspaceRoot: request.workspaceRoot,
      command: request.command,
      args: request.args ?? [],
      ...(typeof request.cwd === "string" ? { cwd: request.cwd } : {}),
      ...(request.shellExecutable ? { shellExecutable: request.shellExecutable } : {}),
      ...(request.sessionId ? { sessionId: request.sessionId } : {}),
      ...(request.agentId ? { agentId: request.agentId } : {}),
    },
    effective: {
      cwd: {
        requested: request.cwd ?? request.workspaceRoot,
        effective: cwd,
        confinedToWorkspace: enforced.cwdConfinement,
      },
      environment,
      environmentPolicy,
      shell: {
        allowed: shellAllowed,
        reason: shellReason,
        ...(request.shellExecutable ? { executable: request.shellExecutable } : {}),
      },
    },
    guarantees,
    limitations,
    enforced,
  };
}

export function createPermissiveIsolationBackend(): IsolationBackend {
  const description = {
    id: "permissive",
    modeId: "permissive" as const,
    guarantees: [
      {
        id: "no-os-confine",
        description: "Does not enforce workspace cwd confinement or environment narrowing.",
      },
      {
        id: "transparent-plan",
        description: "Returns a faithful execution plan without attempting sandbox enforcement.",
      },
    ],
    limitations: [
      {
        id: "no-isolation",
        description: "Provides no OS-level isolation or child-process mediation.",
      },
    ],
  };

  return {
    id: "permissive",
    modeId: "permissive",
    describe() {
      return description;
    },
    plan(request: IsolationRequest): IsolationExplanation {
      const cwd = resolve(request.workspaceRoot, request.cwd ?? request.workspaceRoot);
      const environmentPolicy = {
        baseKeys: summarizeEnvironmentKeys(request.baseEnvironment),
        forwardedKeys: summarizeEnvironmentKeys(request.baseEnvironment),
        blockedKeys: [],
        injectedKeys: [],
        inheritedParentEnvironment: true,
      };

      return buildBaseExplanation(
        "permissive",
        "permissive",
        request,
        cwd,
        true,
        "Permissive mode leaves shell execution and environment inheritance unchanged.",
        environmentPolicy,
        { ...request.baseEnvironment },
        "Allowed by permissive isolation mode",
        "allow",
        description.guarantees,
        description.limitations,
        {
          cwdConfinement: false,
          envNarrowing: false,
          shellGate: false,
        },
      );
    },
    prepareProcess(request: IsolationRequest): IsolationProcessSpec {
      const plan = this.plan(request);
      return {
        command: request.command,
        args: request.args ?? [],
        cwd: plan.effective.cwd.effective,
        env: plan.effective.environment,
        shell: plan.effective.shell.allowed,
      };
    },
  };
}

export function createWorkspaceOnlyLocalIsolationBackend(
  options: WorkspaceOnlyLocalIsolationOptions = {},
): IsolationBackend {
  const allowedEnvKeys = options.allowedEnvKeys ?? ["HOME", "LANG", "LC_ALL", "TERM", "TZ"];
  const allowShell = options.allowShell ?? true;
  const shellExecutable = options.shellExecutable ?? "sh";
  const description = {
    id: "workspace-only-local",
    modeId: "workspace-only-local" as const,
    guarantees: [
      {
        id: "cwd-confined",
        description: "Rejects execution if the requested cwd escapes the declared workspace root.",
      },
      {
        id: "env-narrowed",
        description: "Forwards only an explicit allowlist of environment keys plus injected runtime keys.",
      },
      {
        id: "shell-metadata",
        description: "Reports whether shell execution is allowed for the requested command and session.",
      },
    ],
    limitations: [
      {
        id: "no-container",
        description: "Does not provide container, mount, syscall, or kernel-level isolation.",
      },
      {
        id: "caller-must-use-plan",
        description: "Truthfulness depends on the caller using the returned process spec instead of bypassing it.",
      },
    ],
  };

  return {
    id: "workspace-only-local",
    modeId: "workspace-only-local",
    describe() {
      return description;
    },
    plan(request: IsolationRequest): IsolationExplanation {
      const requestedCwd = request.cwd ?? request.workspaceRoot;
      const cwd = resolve(request.workspaceRoot, requestedCwd);
      const cwdInsideRoot = isInsideRoot(request.workspaceRoot, cwd);

      if (!cwdInsideRoot) {
        const explanation = buildBaseExplanation(
          "workspace-only-local",
          "workspace-only-local",
          request,
          cwd,
          false,
          "Denied because the requested cwd escapes the workspace root.",
          {
            baseKeys: summarizeEnvironmentKeys(request.baseEnvironment),
            forwardedKeys: [],
            blockedKeys: summarizeEnvironmentKeys(request.baseEnvironment),
            injectedKeys: [],
            inheritedParentEnvironment: false,
          },
          {},
          "Requested cwd escapes the workspace root",
          "deny",
          description.guarantees,
          description.limitations,
          {
            cwdConfinement: true,
            envNarrowing: true,
            shellGate: true,
          },
        );
        return explanation;
      }

      const injectedEnvironment = {
        PWD: cwd,
        ASH_ISOLATION_MODE: "workspace-only-local",
      };
      const narrowed = narrowEnvironment(request.baseEnvironment, allowedEnvKeys, injectedEnvironment);
      const shellAllowed = allowShell;
      const shellReason = shellAllowed
        ? `Shell execution is permitted in workspace-only-local mode using ${shellExecutable}.`
        : "Shell execution is disabled by the active isolation configuration.";

      return buildBaseExplanation(
        "workspace-only-local",
        "workspace-only-local",
        request,
        cwd,
        shellAllowed,
        shellReason,
        {
          baseKeys: summarizeEnvironmentKeys(request.baseEnvironment),
          forwardedKeys: narrowed.forwardedKeys,
          blockedKeys: narrowed.blockedKeys,
          injectedKeys: Object.keys(injectedEnvironment).sort(),
          inheritedParentEnvironment: false,
        },
        narrowed.environment,
        shellAllowed
          ? "Allowed by workspace-only-local isolation mode"
          : "Denied because shell execution is disabled for this isolation mode",
        shellAllowed ? "allow" : "deny",
        description.guarantees,
        description.limitations,
        {
          cwdConfinement: true,
          envNarrowing: true,
          shellGate: true,
        },
      );
    },
    prepareProcess(request: IsolationRequest): IsolationProcessSpec {
      const plan = this.plan(request);
      if (plan.decision === "deny") {
        throw new IsolationError(plan.reason, "ERR_ISOLATION_DENIED", {
          backendId: plan.backendId,
          modeId: plan.modeId,
          cwd: plan.effective.cwd.effective,
        });
      }

      return {
        command: request.command,
        args: request.args ?? [],
        cwd: plan.effective.cwd.effective,
        env: plan.effective.environment,
        shell: plan.effective.shell.allowed,
      };
    },
  };
}
