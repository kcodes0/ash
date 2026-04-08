import { chmod, writeFile } from "node:fs/promises";
import type { DetectedShell, InstallPaths } from "./types.js";
import { ensureDir } from "../util/fs.js";
import { renderUserPath } from "./paths.js";

export function completionFilename(shell: DetectedShell): string {
  if (shell === "fish") {
    return "ash.fish";
  }
  if (shell === "zsh") {
    return "_ash";
  }
  return "ash";
}

export function renderCompletion(shell: DetectedShell): string {
  const commands = [
    "workspace",
    "operations",
    "policy",
    "operation",
    "agent",
    "session",
    "adapter",
    "run",
    "flow",
    "install",
    "completion",
    "init",
    "version",
  ];

  if (shell === "fish") {
    return commands.map((command) => `complete -c ash -f -a "${command}"`).join("\n");
  }

  if (shell === "zsh") {
    return [
      "#compdef ash",
      "",
      "local -a commands",
      `commands=(${commands.map((command) => `'${command}'`).join(" ")})`,
      "_describe 'command' commands",
    ].join("\n");
  }

  return [
    "_ash_completions() {",
    `  COMPREPLY=( $(compgen -W "${commands.join(" ")}" -- "\${COMP_WORDS[\${COMP_CWORD}]}") )`,
    "}",
    "complete -F _ash_completions ash",
  ].join("\n");
}

export async function installCompletion(paths: InstallPaths): Promise<string> {
  await ensureDir(paths.completionDir);
  const target = `${paths.completionDir}/${completionFilename(paths.shell)}`;
  await writeFile(target, `${renderCompletion(paths.shell)}\n`, "utf8");
  await chmod(target, 0o644);
  return target;
}

export function completionHint(paths: InstallPaths): string {
  const rendered = renderUserPath(paths.completionDir, paths.homeDir);
  if (paths.shell === "fish") {
    return `fish loads completions from ${rendered} automatically`;
  }
  if (paths.shell === "zsh") {
    return `add ${rendered} to fpath before running compinit if your shell does not already load it`;
  }
  return `source ${rendered}/${completionFilename(paths.shell)} from your shell startup file if completions are not already loaded`;
}
