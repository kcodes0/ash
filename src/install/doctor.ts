import { access } from "node:fs/promises";
import { loadInstallConfig } from "./config.js";
import { readPathAdvice, resolveInstallPaths } from "./paths.js";
import type { DoctorReport, DetectedShell } from "./types.js";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function collectDoctorReport(options: {
  shell?: DetectedShell;
  configRoot?: string;
  dataRoot?: string;
  cacheRoot?: string;
  binDir?: string;
} = {}): Promise<DoctorReport> {
  const paths = await resolveInstallPaths(options);
  const config = await loadInstallConfig(paths.configFile);
  const advice = await readPathAdvice(paths);
  const completionPath =
    paths.shell === "fish"
      ? `${paths.completionDir}/ash.fish`
      : `${paths.completionDir}/${paths.shell === "zsh" ? "_ash" : "ash"}`;

  return {
    install: {
      platform: paths.platform,
      arch: paths.arch,
      shell: paths.shell,
      configFile: paths.configFile,
      dataRoot: paths.dataRoot,
      installRoot: paths.installRoot,
      binDir: paths.binDir,
      currentBinPath: paths.currentBinPath,
      completionDir: paths.completionDir,
    },
    config: {
      exists: Boolean(config),
      path: paths.configFile,
      ...(config
        ? {
            workspaceStateDirName: config.defaults.workspaceStateDirName,
            approvalMode: config.defaults.approvalMode,
            isolationMode: config.defaults.isolationMode,
          }
        : {}),
    },
    path: {
      currentPathHasBinDir: paths.currentPathHasBinDir,
      snippet: advice.snippet,
      alreadyPresent: advice.alreadyPresent,
      ...(advice.targetFile ? { shellRcFile: advice.targetFile } : {}),
    },
    completion: {
      shell: paths.shell,
      path: completionPath,
      exists: await exists(completionPath),
    },
  };
}
