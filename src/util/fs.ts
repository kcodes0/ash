import { relative, resolve } from "node:path";
import { mkdir } from "node:fs/promises";

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export function resolveWithinRoot(root: string, target: string): string {
  const resolvedRoot = resolve(root);
  const resolvedTarget = resolve(root, target);
  const rel = relative(resolvedRoot, resolvedTarget);

  if (rel === ".." || rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)) {
    throw new Error(`Path escapes workspace root: ${target}`);
  }

  return resolvedTarget;
}
