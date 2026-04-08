import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(repoRoot, "dist", "cli.js");

test("ash init writes config, doctor reports it, and runtime defaults take effect", async () => {
  const root = await mkdtemp(join(tmpdir(), "ash-install-"));
  const workspace = join(root, "workspace");
  const configRoot = join(root, "config");
  const dataRoot = join(root, "data");
  const cacheRoot = join(root, "cache");
  const binDir = join(root, "bin");

  try {
    await mkdir(workspace, { recursive: true });
    const initialized = await execFileAsync(
      "node",
      [
        cliPath,
        "init",
        "--yes",
        "--config-root",
        configRoot,
        "--data-root",
        dataRoot,
        "--cache-root",
        cacheRoot,
        "--bin-dir",
        binDir,
        "--shell",
        "bash",
        "--approval-mode",
        "auto-deny",
        "--isolation-mode",
        "permissive",
        "--workspace-state-dir",
        ".ash-custom",
        "--skip-completions",
      ],
      { cwd: workspace },
    );
    const init = JSON.parse(initialized.stdout);
    assert.equal(init.status, "created");
    assert.equal(init.config.defaults.approvalMode, "auto-deny");
    assert.equal(init.config.defaults.isolationMode, "permissive");
    assert.equal(init.config.defaults.workspaceStateDirName, ".ash-custom");

    const config = JSON.parse(await readFile(join(configRoot, "config.json"), "utf8"));
    assert.equal(config.defaults.workspaceStateDirName, ".ash-custom");

    const doctorResult = await execFileAsync(
      "node",
      [
        cliPath,
        "install",
        "doctor",
        "--config-root",
        configRoot,
        "--data-root",
        dataRoot,
        "--cache-root",
        cacheRoot,
        "--bin-dir",
        binDir,
        "--shell",
        "bash",
      ],
      { cwd: workspace },
    );
    const doctor = JSON.parse(doctorResult.stdout);
    assert.equal(doctor.config.exists, true);
    assert.equal(doctor.config.approvalMode, "auto-deny");
    assert.equal(doctor.config.isolationMode, "permissive");

    const created = await execFileAsync(
      "node",
      [cliPath, "session", "create", "--attach", "codex-primary"],
      {
        cwd: workspace,
        env: {
          ...process.env,
          ASH_CONFIG_ROOT: configRoot,
          ASH_DATA_ROOT: dataRoot,
          ASH_CACHE_ROOT: cacheRoot,
          ASH_BIN_DIR: binDir,
        },
      },
    );
    const session = JSON.parse(created.stdout);
    assert.ok(session.sessionId);

    const inspected = await execFileAsync(
      "node",
      [cliPath, "session", "inspect", "--session", session.sessionId],
      {
        cwd: workspace,
        env: {
          ...process.env,
          ASH_CONFIG_ROOT: configRoot,
          ASH_DATA_ROOT: dataRoot,
          ASH_CACHE_ROOT: cacheRoot,
          ASH_BIN_DIR: binDir,
        },
      },
    );
    const inspection = JSON.parse(inspected.stdout);
    assert.equal(inspection.isolation.modeId, "permissive");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("completion print and install are usable for bash", async () => {
  const root = await mkdtemp(join(tmpdir(), "ash-completion-"));
  const configRoot = join(root, "config");
  const dataRoot = join(root, "data");
  const cacheRoot = join(root, "cache");

  try {
    const printed = await execFileAsync(
      "node",
      [cliPath, "completion", "print", "--shell", "bash", "--config-root", configRoot, "--data-root", dataRoot, "--cache-root", cacheRoot],
    );
    assert.match(printed.stdout, /complete -F _ash_completions ash/);

    const installed = await execFileAsync(
      "node",
      [cliPath, "completion", "install", "--shell", "bash", "--config-root", configRoot, "--data-root", dataRoot, "--cache-root", cacheRoot],
    );
    const installation = JSON.parse(installed.stdout);
    assert.match(installation.target, /config\/completions\/bash\/ash$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
