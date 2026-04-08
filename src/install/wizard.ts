import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { installCompletion } from "./completion.js";
import { buildInstallConfig, ensureInstallDirectories, loadInstallConfig, writeInstallConfig } from "./config.js";
import { readPathAdvice, resolveInstallPaths } from "./paths.js";
import type { ApprovalBrokerMode } from "../models/policy.js";
import type { IsolationModeId } from "../isolation/types.js";
import type { DetectedShell, InitOptions, InitResult } from "./types.js";
import { AshError } from "../util/errors.js";

function boolFrom(value: string | undefined): boolean | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  if (value === "1" || value.toLowerCase() === "true" || value.toLowerCase() === "yes") {
    return true;
  }
  if (value === "0" || value.toLowerCase() === "false" || value.toLowerCase() === "no") {
    return false;
  }
  return undefined;
}

function envDefaultApprovalMode(): ApprovalBrokerMode | undefined {
  const value = process.env.ASH_INIT_APPROVAL_MODE;
  if (
    value === "auto-approve" ||
    value === "auto-deny" ||
    value === "interactive-terminal" ||
    value === "recorded-override"
  ) {
    return value;
  }
  return undefined;
}

function envDefaultIsolationMode(): IsolationModeId | undefined {
  const value = process.env.ASH_INIT_ISOLATION_MODE;
  if (value === "permissive" || value === "workspace-only-local") {
    return value;
  }
  return undefined;
}

async function promptWithDefault(rl: ReturnType<typeof createInterface>, label: string, fallback: string): Promise<string> {
  const answer = (await rl.question(`${label} [${fallback}]: `)).trim();
  return answer.length === 0 ? fallback : answer;
}

async function promptYesNo(
  rl: ReturnType<typeof createInterface>,
  label: string,
  fallback: boolean,
): Promise<boolean> {
  const rendered = fallback ? "Y/n" : "y/N";
  const answer = (await rl.question(`${label} [${rendered}]: `)).trim().toLowerCase();
  if (answer.length === 0) {
    return fallback;
  }
  return answer === "y" || answer === "yes";
}

async function summarizeExistingConfig(path: string): Promise<string | undefined> {
  try {
    const content = await readFile(path, "utf8");
    return content;
  } catch {
    return undefined;
  }
}

export async function runInitWizard(options: InitOptions = {}): Promise<InitResult> {
  const nonInteractive =
    options.yes === true ||
    process.env.CI === "1" ||
    process.env.CI === "true" ||
    process.env.ASH_INSTALL_NONINTERACTIVE === "1";

  const resolveOptions: {
    configRoot?: string;
    dataRoot?: string;
    cacheRoot?: string;
    binDir?: string;
    shell?: DetectedShell;
  } = {};
  const configRoot = options.configRoot ?? process.env.ASH_CONFIG_ROOT;
  const dataRoot = options.dataRoot ?? process.env.ASH_DATA_ROOT;
  const cacheRoot = options.cacheRoot ?? process.env.ASH_CACHE_ROOT;
  const binDir = options.binDir ?? process.env.ASH_BIN_DIR;
  const shell = options.shell ?? (process.env.ASH_INIT_SHELL as DetectedShell | undefined);
  if (configRoot) {
    resolveOptions.configRoot = configRoot;
  }
  if (dataRoot) {
    resolveOptions.dataRoot = dataRoot;
  }
  if (cacheRoot) {
    resolveOptions.cacheRoot = cacheRoot;
  }
  if (binDir) {
    resolveOptions.binDir = binDir;
  }
  if (shell) {
    resolveOptions.shell = shell;
  }
  const paths = await resolveInstallPaths(resolveOptions);
  const existing = await loadInstallConfig(paths.configFile);
  if (existing && options.force !== true && nonInteractive) {
    return {
      status: "unchanged",
      config: existing,
      configFile: paths.configFile,
      createdPaths: [],
      pathAdvice: await readPathAdvice(paths),
    };
  }

  let approvalMode = options.approvalMode ?? envDefaultApprovalMode() ?? existing?.defaults.approvalMode ?? "interactive-terminal";
  let isolationMode = options.isolationMode ?? envDefaultIsolationMode() ?? existing?.defaults.isolationMode ?? "workspace-only-local";
  let workspaceStateDirName =
    options.workspaceStateDirName ??
    process.env.ASH_INIT_WORKSPACE_STATE_DIR ??
    existing?.defaults.workspaceStateDirName ??
    ".ash-state";
  let installCompletions =
    options.installCompletions ??
    boolFrom(process.env.ASH_INIT_INSTALL_COMPLETIONS) ??
    existing?.defaults.installCompletions ??
    true;

  if (!nonInteractive) {
    if (existing && options.force !== true) {
      const summary = await summarizeExistingConfig(paths.configFile);
      throw new AshError(
        "ash config already exists; rerun with --force to reconfigure",
        "ERR_INIT_EXISTS",
        {
          configFile: paths.configFile,
          existingConfig: summary,
        },
      );
    }

    const rl = createInterface({ input, output });
    try {
      output.write("ash first-run setup\n");
      output.write(`Config file: ${paths.configFile}\n`);
      output.write(`Global data root: ${paths.dataRoot}\n`);
      approvalMode = (await promptWithDefault(rl, "Default approval mode", approvalMode)) as ApprovalBrokerMode;
      isolationMode = (await promptWithDefault(rl, "Default isolation mode", isolationMode)) as IsolationModeId;
      workspaceStateDirName = await promptWithDefault(rl, "Per-project state directory name", workspaceStateDirName);
      installCompletions = await promptYesNo(rl, `Install ${paths.shell} completions`, installCompletions);
    } finally {
      rl.close();
    }
  }

  const config = buildInstallConfig(paths, {
    approvalMode,
    isolationMode,
    workspaceStateDirName,
    installCompletions,
  });

  await ensureInstallDirectories(paths);
  await writeInstallConfig(paths.configFile, {
    ...config,
    ...(existing ? { createdAt: existing.createdAt, updatedAt: new Date().toISOString() } : {}),
  });

  let completionInstalled: string | undefined;
  if (installCompletions) {
    completionInstalled = await installCompletion(paths);
  }

  return {
    status: existing ? "updated" : "created",
    config,
    configFile: paths.configFile,
    createdPaths: [paths.configRoot, paths.dataRoot, paths.cacheRoot, paths.binDir],
    ...(completionInstalled ? { completionInstalled } : {}),
    pathAdvice: await readPathAdvice(paths),
  };
}
