import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const installScript = join(repoRoot, "scripts", "install.sh");

test("bootstrap installer can install from a local source tree into a temp prefix", async () => {
  const root = await mkdtemp(join(tmpdir(), "ash-installer-"));
  const installRoot = join(root, "install");
  const binDir = join(root, "bin");
  const configRoot = join(root, "config");
  const dataRoot = join(root, "data");
  const cacheRoot = join(root, "cache");
  const binPath = join(binDir, "ash");

  try {
    await execFileAsync(
      "sh",
      [
        installScript,
        "--source-dir",
        repoRoot,
        "--install-root",
        installRoot,
        "--bin-dir",
        binDir,
        "--config-root",
        configRoot,
        "--data-root",
        dataRoot,
        "--cache-root",
        cacheRoot,
        "--modify-path",
        "no",
        "--yes",
        "--skip-build",
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          ASH_INIT_INSTALL_COMPLETIONS: "0",
        },
      },
    );

    await access(binPath);
    const doctor = await execFileAsync(
      binPath,
      [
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
      { cwd: root },
    );
    const report = JSON.parse(doctor.stdout);
    assert.equal(report.config.exists, true);
    assert.equal(report.install.binDir, binDir);

    const config = JSON.parse(await readFile(join(configRoot, "config.json"), "utf8"));
    assert.equal(config.directories.binDir, binDir);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
