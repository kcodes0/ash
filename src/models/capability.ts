export type CapabilityResourceKind =
  | "filesystem"
  | "network"
  | "process"
  | "service"
  | "browser"
  | "database"
  | "secret"
  | "workspace"
  | "custom";

export interface CapabilitySelector {
  kind: CapabilityResourceKind;
  value: string;
}

export interface CapabilityDescriptor {
  id: string;
  description: string;
  kind: CapabilityResourceKind;
  selectors?: CapabilitySelector[];
  readOnly?: boolean;
  destructive?: boolean;
}

export interface CapabilityGrant {
  capability: string;
  selectorPatterns?: CapabilitySelector[];
}

export interface CapabilityRequirement {
  capability: string;
  selectors?: CapabilitySelector[];
}
