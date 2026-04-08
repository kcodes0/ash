import assert from "node:assert/strict";
import test from "node:test";
import {
  IsolationError,
  createPermissiveIsolationBackend,
  createWorkspaceOnlyLocalIsolationBackend,
} from "../dist/isolation/index.js";

const workspaceRoot = "/workspace/project";
const baseEnvironment = {
  PATH: "/usr/local/bin:/usr/bin",
  HOME: "/Users/jason",
  TERM: "xterm-256color",
  SECRET_TOKEN: "shh",
};

test("permissive mode describes a non-enforcing plan", () => {
  const backend = createPermissiveIsolationBackend();
  const description = backend.describe();
  const plan = backend.plan({
    workspaceRoot,
    cwd: "../outside-is-not-blocked",
    command: "pwd",
    args: [],
    baseEnvironment,
  });

  assert.equal(description.modeId, "permissive");
  assert.equal(plan.decision, "allow");
  assert.equal(plan.enforced.cwdConfinement, false);
  assert.equal(plan.enforced.envNarrowing, false);
  assert.equal(plan.effective.cwd.effective, "/workspace/outside-is-not-blocked");
  assert.equal(plan.effective.environment.SECRET_TOKEN, "shh");
  assert.equal(plan.effective.shell.allowed, true);
  assert.ok(plan.guarantees.some((item) => item.id === "transparent-plan"));
  assert.ok(plan.limitations.some((item) => item.id === "no-isolation"));
});

test("workspace-only-local mode confines cwd and narrows environment", () => {
  const backend = createWorkspaceOnlyLocalIsolationBackend({
    allowedEnvKeys: ["HOME", "TERM"],
    allowShell: true,
    shellExecutable: "sh",
  });

  const plan = backend.plan({
    workspaceRoot,
    cwd: "src",
    command: "node",
    args: ["--version"],
    baseEnvironment,
    agentId: "codex-primary",
    sessionId: "session-1",
  });

  assert.equal(plan.decision, "allow");
  assert.equal(plan.effective.cwd.confinedToWorkspace, true);
  assert.equal(plan.effective.cwd.effective, "/workspace/project/src");
  assert.equal(plan.effective.environment.PWD, "/workspace/project/src");
  assert.equal(plan.effective.environment.ASH_ISOLATION_MODE, "workspace-only-local");
  assert.equal(plan.effective.environment.SECRET_TOKEN, undefined);
  assert.equal(plan.effective.environment.HOME, "/Users/jason");
  assert.equal(plan.effective.environment.TERM, "xterm-256color");
  assert.equal(plan.effective.shell.allowed, true);
  assert.ok(plan.effective.environmentPolicy.forwardedKeys.includes("PATH"));
  assert.ok(plan.effective.environmentPolicy.blockedKeys.includes("SECRET_TOKEN"));

  const spec = backend.prepareProcess({
    workspaceRoot,
    cwd: "src",
    command: "node",
    args: ["--version"],
    baseEnvironment,
  });

  assert.equal(spec.cwd, "/workspace/project/src");
  assert.equal(spec.env.PWD, "/workspace/project/src");
  assert.equal(spec.env.SECRET_TOKEN, undefined);
});

test("workspace-only-local mode denies cwd escape and surfaces a structured error", () => {
  const backend = createWorkspaceOnlyLocalIsolationBackend({ allowShell: false });
  const plan = backend.plan({
    workspaceRoot,
    cwd: "../../etc",
    command: "pwd",
    args: [],
    baseEnvironment,
  });

  assert.equal(plan.decision, "deny");
  assert.equal(plan.effective.shell.allowed, false);
  assert.equal(plan.enforced.cwdConfinement, true);
  assert.match(plan.reason, /escapes the workspace root/);
  assert.ok(plan.limitations.some((item) => item.id === "no-container"));

  assert.throws(
    () =>
      backend.prepareProcess({
        workspaceRoot,
        cwd: "../../etc",
        command: "pwd",
        args: [],
        baseEnvironment,
      }),
    IsolationError,
  );
});
