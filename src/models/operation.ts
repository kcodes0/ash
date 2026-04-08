import type { CapabilityRequirement } from "./capability.js";

export type SchemaPrimitive =
  | "string"
  | "number"
  | "boolean"
  | "object"
  | "array"
  | "null";

export interface SchemaField {
  type: SchemaPrimitive;
  description: string;
  required?: boolean;
  enum?: string[];
  properties?: Record<string, SchemaField>;
  items?: SchemaField;
}

export type SideEffectClass =
  | "read"
  | "write"
  | "external"
  | "process"
  | "mixed";

export type DestructivenessClass =
  | "none"
  | "low"
  | "moderate"
  | "high";

export type TrustBoundary =
  | "workspace"
  | "host"
  | "network"
  | "third_party"
  | "user_data";

export interface ApprovalHint {
  defaultPolicy?: "allow" | "deny" | "require_approval";
  reason?: string;
}

export interface OperationMetadata {
  id: string;
  namespace: string;
  description: string;
  inputSchema: SchemaField;
  outputSchema: SchemaField;
  sideEffects: SideEffectClass;
  destructiveness: DestructivenessClass;
  requiredCapabilities: CapabilityRequirement[];
  trustBoundaries: TrustBoundary[];
  dryRunSupported: boolean;
  approval?: ApprovalHint;
  auditLabels?: string[];
}

export interface InvocationContext {
  workspaceId: string;
  agentId: string;
  sessionId: string;
  attachmentId?: string;
  leaseId?: string;
  dryRun?: boolean;
  runtime?: {
    process?: {
      cwd?: string;
      env?: Record<string, string>;
      shellAllowed?: boolean;
      isolationMode?: string;
    };
  };
  targets?: {
    filesystemPaths?: string[];
    httpMethod?: string;
    httpUrls?: string[];
    serviceIds?: string[];
  };
}

export interface OperationInvocation<TInput = unknown> {
  operationId: string;
  input: TInput;
  context: InvocationContext;
}

export interface OperationResult<TOutput = unknown> {
  ok: boolean;
  output?: TOutput;
  error?: string;
  simulated: boolean;
  audit: Record<string, string | number | boolean>;
}

export interface RegisteredOperation<TInput = unknown, TOutput = unknown> {
  metadata: OperationMetadata;
  invoke: (
    input: TInput,
    context: InvocationContext,
  ) => Promise<OperationResult<TOutput>>;
}
