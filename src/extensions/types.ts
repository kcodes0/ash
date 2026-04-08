import type { CapabilityDescriptor } from "../models/capability.js";
import type { RegisteredOperation } from "../models/operation.js";
import type { WorkspaceDefinition } from "../models/workspace.js";
import type { AdapterProjectionFile } from "../adapters/types.js";

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  namespaces: string[];
  capabilities?: CapabilityDescriptor[];
  operations?: RegisteredOperation[];
  persistPaths?: string[];
  docs?: string[];
  contributeProjection?: (workspace: WorkspaceDefinition) => Promise<AdapterProjectionFile[]>;
}
