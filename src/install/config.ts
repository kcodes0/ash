import { readFile, writeFile } from "node:fs/promises";
import type { ApprovalBrokerMode } from "../models/policy.js";
import type { IsolationModeId } from "../isolation/types.js";
import type { AshInstallConfig, InitDefaults, InstallPaths } from "./types.js";
import { ensureDir } from "../util/fs.js";
import { join } from "node:path";

export const CURRENT_INSTALL_CONFIG_VERSION = 1;

export function defaultInitDefaults(): InitDefaults {
  return {
    approvalMode: "interactive-terminal",
    isolationMode: "workspace-only-local",
    workspaceStateMode: "per-project",
    workspaceStateDirName: ".ash-state",
    installCompletions: true,
  };
}

export function buildInstallConfig(
  paths: InstallPaths,
  defaults: Partial<InitDefaults> = {},
  timestamp = new Date().toISOString(),
): AshInstallConfig {
  const resolvedDefaults = {
    ...defaultInitDefaults(),
    ...defaults,
  };

  return {
    version: CURRENT_INSTALL_CONFIG_VERSION,
    createdAt: timestamp,
    updatedAt: timestamp,
    directories: {
      configRoot: paths.configRoot,
      dataRoot: paths.dataRoot,
      cacheRoot: paths.cacheRoot,
      installRoot: paths.installRoot,
      binDir: paths.binDir,
      completionDir: paths.completionDir,
    },
    defaults: {
      approvalMode: resolvedDefaults.approvalMode,
      isolationMode: resolvedDefaults.isolationMode,
      workspaceStateMode: resolvedDefaults.workspaceStateMode,
      workspaceStateDirName: resolvedDefaults.workspaceStateDirName,
      installCompletions: resolvedDefaults.installCompletions,
      detectedShell: paths.shell,
    },
  };
}

export async function loadInstallConfig(configFile: string): Promise<AshInstallConfig | undefined> {
  try {
    const content = await readFile(configFile, "utf8");
    return JSON.parse(content) as AshInstallConfig;
  } catch {
    return undefined;
  }
}

export async function writeInstallConfig(
  configFile: string,
  config: AshInstallConfig,
): Promise<void> {
  await ensureDir(config.directories.configRoot);
  await writeFile(configFile, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

export async function mergeAndWriteInstallConfig(
  paths: InstallPaths,
  defaults: Partial<InitDefaults> = {},
): Promise<AshInstallConfig> {
  const existing = await loadInstallConfig(paths.configFile);
  const next = buildInstallConfig(paths, {
    ...(existing ? existing.defaults : {}),
    ...defaults,
  });
  if (existing) {
    next.createdAt = existing.createdAt;
  }
  next.updatedAt = new Date().toISOString();
  await ensureInstallDirectories(paths);
  await writeInstallConfig(paths.configFile, next);
  return next;
}

export async function ensureInstallDirectories(paths: InstallPaths): Promise<void> {
  await Promise.all([
    ensureDir(paths.configRoot),
    ensureDir(paths.dataRoot),
    ensureDir(paths.cacheRoot),
    ensureDir(paths.installRoot),
    ensureDir(paths.receiptRoot),
    ensureDir(paths.binDir),
  ]);
}

export function applyRuntimeDefaults(
  existing: AshInstallConfig | undefined,
  overrides: {
    approvalMode: ApprovalBrokerMode | undefined;
    isolationMode: IsolationModeId | undefined;
    cwd: string;
  },
): {
  approvalMode: ApprovalBrokerMode;
  isolationMode: IsolationModeId;
  stateRoot: string;
} {
  const defaults = existing?.defaults ?? defaultInitDefaults();
  return {
    approvalMode: overrides.approvalMode ?? defaults.approvalMode,
    isolationMode: overrides.isolationMode ?? defaults.isolationMode,
    stateRoot: join(overrides.cwd, defaults.workspaceStateDirName),
  };
}
