import type { ExtensionManifest } from "./types.js";

export class ExtensionRegistry {
  private readonly manifests = new Map<string, ExtensionManifest>();

  register(manifest: ExtensionManifest): void {
    if (this.manifests.has(manifest.id)) {
      throw new Error(`Extension already registered: ${manifest.id}`);
    }

    this.manifests.set(manifest.id, manifest);
  }

  list(): ExtensionManifest[] {
    return [...this.manifests.values()];
  }

  get(id: string): ExtensionManifest | undefined {
    return this.manifests.get(id);
  }
}
