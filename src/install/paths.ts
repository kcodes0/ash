import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import type { DetectedShell, InstallPaths, PathAdvice, SupportedArch, SupportedPlatform } from "./types.js";
import { AshError } from "../util/errors.js";

interface ResolveInstallPathsOptions {
  configRoot?: string;
  dataRoot?: string;
  cacheRoot?: string;
  binDir?: string;
  shell?: DetectedShell;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
}

export function detectSupportedPlatform(platform = process.platform): SupportedPlatform {
  if (platform === "darwin") {
    return "macos";
  }
  if (platform === "linux") {
    return "linux";
  }
  throw new AshError("ash installer currently supports macOS and Linux only", "ERR_INSTALL_PLATFORM", {
    platform,
  });
}

export function detectSupportedArch(arch = process.arch): SupportedArch {
  if (arch === "x64" || arch === "arm64") {
    return arch;
  }
  throw new AshError("ash installer currently supports x64 and arm64 only", "ERR_INSTALL_ARCH", {
    arch,
  });
}

export function detectShell(shellPath = process.env.SHELL): DetectedShell {
  if (!shellPath) {
    return "unknown";
  }
  if (shellPath.includes("zsh")) {
    return "zsh";
  }
  if (shellPath.includes("bash")) {
    return "bash";
  }
  if (shellPath.includes("fish")) {
    return "fish";
  }
  if (shellPath.includes("sh")) {
    return "sh";
  }
  return "unknown";
}

function defaultConfigRoot(platform: SupportedPlatform, homeDir: string, env: NodeJS.ProcessEnv): string {
  if (platform === "macos") {
    return join(homeDir, "Library", "Application Support", "ash");
  }
  const xdg = env.XDG_CONFIG_HOME;
  return join(xdg ?? join(homeDir, ".config"), "ash");
}

function defaultDataRoot(platform: SupportedPlatform, homeDir: string, env: NodeJS.ProcessEnv): string {
  if (platform === "macos") {
    return join(homeDir, "Library", "Application Support", "ash");
  }
  const xdg = env.XDG_DATA_HOME;
  return join(xdg ?? join(homeDir, ".local", "share"), "ash");
}

function defaultCacheRoot(platform: SupportedPlatform, homeDir: string, env: NodeJS.ProcessEnv): string {
  if (platform === "macos") {
    return join(homeDir, "Library", "Caches", "ash");
  }
  const xdg = env.XDG_CACHE_HOME;
  return join(xdg ?? join(homeDir, ".cache"), "ash");
}

function defaultBinDir(homeDir: string): string {
  return join(homeDir, ".local", "bin");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function preferredShellRcFile(shell: DetectedShell, homeDir: string): Promise<string | undefined> {
  if (shell === "zsh") {
    return join(homeDir, ".zprofile");
  }
  if (shell === "bash") {
    const bashProfile = join(homeDir, ".bash_profile");
    if (await fileExists(bashProfile)) {
      return bashProfile;
    }
    return join(homeDir, ".profile");
  }
  if (shell === "fish") {
    return join(homeDir, ".config", "fish", "conf.d", "ash-path.fish");
  }
  if (shell === "sh" || shell === "unknown") {
    return join(homeDir, ".profile");
  }
  return undefined;
}

export async function resolveInstallPaths(options: ResolveInstallPathsOptions = {}): Promise<InstallPaths> {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? homedir();
  const platform = detectSupportedPlatform();
  const arch = detectSupportedArch();
  const shell = options.shell ?? detectShell(env.SHELL);
  const configRoot = resolve(options.configRoot ?? env.ASH_CONFIG_ROOT ?? defaultConfigRoot(platform, homeDir, env));
  const dataRoot = resolve(options.dataRoot ?? env.ASH_DATA_ROOT ?? defaultDataRoot(platform, homeDir, env));
  const cacheRoot = resolve(options.cacheRoot ?? env.ASH_CACHE_ROOT ?? defaultCacheRoot(platform, homeDir, env));
  const binDir = resolve(options.binDir ?? env.ASH_BIN_DIR ?? defaultBinDir(homeDir));
  const shellRcFile = await preferredShellRcFile(shell, homeDir);
  const completionDir =
    shell === "fish"
      ? join(homeDir, ".config", "fish", "completions")
      : join(configRoot, "completions", shell === "unknown" ? "sh" : shell);

  return {
    homeDir,
    platform,
    arch,
    shell,
    configRoot,
    configFile: join(configRoot, "config.json"),
    dataRoot,
    cacheRoot,
    installRoot: join(dataRoot, "install"),
    receiptRoot: join(dataRoot, "install", "receipts"),
    binDir,
    currentBinPath: join(binDir, "ash"),
    completionDir,
    currentPathHasBinDir: hasPathEntry(binDir, env.PATH),
    ...(shellRcFile ? { shellRcFile } : {}),
  };
}

export function hasPathEntry(entry: string, pathValue = process.env.PATH): boolean {
  if (!pathValue) {
    return false;
  }
  const resolvedEntry = resolve(entry);
  return pathValue.split(":").some((segment) => resolve(segment) === resolvedEntry);
}

export function renderUserPath(path: string, homeDir: string): string {
  const rel = relative(homeDir, path);
  if (!rel.startsWith("..")) {
    return rel.length === 0 ? "~" : `~/${rel}`;
  }
  return path;
}

function renderShellPath(path: string, homeDir: string): string {
  const rel = relative(homeDir, path);
  if (!rel.startsWith("..")) {
    return rel.length === 0 ? "$HOME" : `$HOME/${rel}`;
  }
  return path;
}

export function pathSnippetFor(shell: DetectedShell, binDir: string, homeDir: string): string {
  const rendered = renderShellPath(binDir, homeDir);
  if (shell === "fish") {
    return [
      `if not contains -- "${rendered}" $PATH`,
      `    set -gx PATH "${rendered}" $PATH`,
      "end",
    ].join("\n");
  }

  return [
    "# ash PATH",
    `export PATH="${rendered}:$PATH"`,
  ].join("\n");
}

export async function readPathAdvice(paths: InstallPaths): Promise<PathAdvice> {
  const snippet = pathSnippetFor(paths.shell, paths.binDir, paths.homeDir);
  const targetFile = paths.shellRcFile;
  const alreadyPresent =
    typeof targetFile === "string"
      ? await fileContains(targetFile, "ash PATH", paths.shell === "fish" ? snippet : undefined)
      : false;

  return {
    shell: paths.shell,
    snippet,
    alreadyPresent: paths.currentPathHasBinDir || alreadyPresent,
    ...(targetFile ? { targetFile } : {}),
  };
}

async function fileContains(path: string, marker: string, snippet?: string): Promise<boolean> {
  try {
    const content = await readFile(path, "utf8");
    return content.includes(marker) || (typeof snippet === "string" && content.includes(snippet));
  } catch {
    return false;
  }
}

export function releaseAssetBasename(version: string, platform: SupportedPlatform, arch: SupportedArch): string {
  return `ash-v${version}-${platform}-${arch}.tar.gz`;
}

export function releaseChecksumBasename(version: string, platform: SupportedPlatform, arch: SupportedArch): string {
  return `${releaseAssetBasename(version, platform, arch)}.sha256`;
}

export function ensureInside(path: string, root: string): string {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  const rel = relative(resolvedRoot, resolvedPath);
  if (rel === ".." || rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)) {
    throw new AshError("Path escapes expected root", "ERR_INSTALL_PATH_ESCAPE", {
      path: resolvedPath,
      root: resolvedRoot,
    });
  }
  return resolvedPath;
}

export function receiptPath(installRoot: string, receiptRoot: string, timestamp: string): string {
  const safe = timestamp.replaceAll(":", "-");
  return ensureInside(join(receiptRoot, `install-${safe}.json`), dirname(join(installRoot, "placeholder")));
}
