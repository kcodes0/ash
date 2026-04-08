import type {
  ApprovalPolicySet,
  ApprovalRequest,
  ApprovalRule,
  ApprovalRuleEffect,
} from "../models/policy.js";

function matchPattern(pattern: string, value: string): boolean {
  if (pattern === "*") {
    return true;
  }

  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");

  return new RegExp(`^${escaped}$`).test(value);
}

function sortRules(rules: ApprovalRule[]): ApprovalRule[] {
  return [...rules].sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0));
}

function ruleMatches(rule: ApprovalRule, request: ApprovalRequest): boolean {
  const operationMatch =
    !rule.operationPatterns ||
    rule.operationPatterns.some((pattern) => matchPattern(pattern, request.operationId));

  const capabilityMatch =
    !rule.capabilityPatterns ||
    rule.capabilityPatterns.some((pattern) => matchPattern(pattern, request.capabilityClass)) ||
    request.requiredCapabilities.some((capability) =>
      rule.capabilityPatterns?.some((pattern) => matchPattern(pattern, capability)),
    );

  const destructivenessMatch =
    !rule.destructiveness || rule.destructiveness.includes(request.destructiveness);

  const workspaceMatch =
    !rule.workspaceIds || rule.workspaceIds.some((pattern) => matchPattern(pattern, request.workspaceId));

  const agentMatch =
    !rule.agentIds || rule.agentIds.some((pattern) => matchPattern(pattern, request.agentId));

  const fingerprintMatch =
    !rule.requestFingerprintPatterns ||
    rule.requestFingerprintPatterns.some((pattern) => matchPattern(pattern, request.fingerprint));

  return (
    operationMatch &&
    capabilityMatch &&
    destructivenessMatch &&
    workspaceMatch &&
    agentMatch &&
    fingerprintMatch
  );
}

export interface ApprovalPolicyEvaluation {
  decision: ApprovalRuleEffect;
  matchedRuleIds: string[];
  reason: string;
}

export function evaluateApprovalPolicy(
  policy: ApprovalPolicySet | undefined,
  request: ApprovalRequest,
): ApprovalPolicyEvaluation | undefined {
  if (!policy) {
    return undefined;
  }

  const applicable = [
    ...policy.defaults,
    ...(policy.agentOverrides?.find((override) => override.agentId === request.agentId)?.rules ?? []),
  ];

  const sorted = sortRules(applicable);
  const matched = sorted.filter((rule) => ruleMatches(rule, request));
  const winner = matched[0];

  if (!winner) {
    return undefined;
  }

  return {
    decision: winner.effect,
    matchedRuleIds: matched.map((rule) => rule.id),
    reason: winner.description,
  };
}
