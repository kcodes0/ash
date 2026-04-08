import type {
  AdapterBootstrapInstruction,
  AdapterCompatibilityWarning,
  AdapterConceptDiagnostic,
  AdapterConceptKind,
  AdapterDiagnostics,
  AdapterProjectionArtifact,
  ProjectedCapability,
} from "./types.js";

export function capability(
  id: string,
  description: string,
  scope: string,
  access: ProjectedCapability["access"],
  source: ProjectedCapability["source"],
): ProjectedCapability {
  return { id, description, scope, access, source };
}

export function artifact(
  path: string,
  content: string,
  kind: AdapterProjectionArtifact["kind"],
  description: string,
  disposable = true,
): AdapterProjectionArtifact {
  return {
    path,
    content,
    kind,
    disposable,
    description,
  };
}

export function bootstrap(title: string, body: string): AdapterBootstrapInstruction {
  return { title, body };
}

export function warning(
  code: string,
  severity: AdapterCompatibilityWarning["severity"],
  message: string,
  remediation?: string,
): AdapterCompatibilityWarning {
  return remediation
    ? { code, severity, message, remediation }
    : { code, severity, message };
}

export function concept(
  id: string,
  label: string,
  kind: AdapterConceptKind,
  fidelity: AdapterConceptDiagnostic["fidelity"],
  reason: string,
  target?: string,
): AdapterConceptDiagnostic {
  return target
    ? { id, label, kind, fidelity, reason, target }
    : { id, label, kind, fidelity, reason };
}

export function diagnostics(
  summary: string,
  capabilities: ProjectedCapability[],
  artifacts: AdapterProjectionArtifact[],
  warnings: AdapterCompatibilityWarning[],
  environment: Record<string, string>,
  notes: string[],
  concepts: AdapterConceptDiagnostic[],
): AdapterDiagnostics {
  return {
    summary,
    artifactCount: artifacts.length,
    capabilityCount: capabilities.length,
    warningCount: warnings.length,
    environmentKeys: Object.keys(environment),
    notes,
    concepts,
    projectedConceptCount: concepts.filter((item) => item.fidelity === "projected").length,
    degradedConceptCount: concepts.filter((item) => item.fidelity === "degraded").length,
    unsupportedConceptCount: concepts.filter((item) => item.fidelity === "unsupported").length,
  };
}
