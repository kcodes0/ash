import type { RegisteredOperation } from "../models/operation.js";
import type { PolicyEvaluation, PolicyRule, PolicySet } from "../models/policy.js";

function matchPattern(pattern: string, value: string): boolean {
  if (pattern === "*") {
    return true;
  }

  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");

  return new RegExp(`^${escaped}$`).test(value);
}

function ruleMatches(
  rule: PolicyRule,
  operation: RegisteredOperation<any, any>,
  agentId: string,
  context: {
    paths: string[];
    domains: string[];
    httpMethod?: string;
  },
): boolean {
  const operationMatch =
    !rule.operationPatterns ||
    rule.operationPatterns.some((pattern) => matchPattern(pattern, operation.metadata.id));

  const capabilityMatch =
    !rule.capabilityPatterns ||
    operation.metadata.requiredCapabilities.some((req) =>
      rule.capabilityPatterns?.some((pattern) => matchPattern(pattern, req.capability)),
    );

  const agentMatch =
    !rule.agentIds || rule.agentIds.some((pattern) => matchPattern(pattern, agentId));

  const pathMatch =
    !rule.pathPatterns ||
    context.paths.some((path) =>
      rule.pathPatterns?.some((pattern) => matchPattern(pattern, path)),
    );

  const domainMatch =
    !rule.domainPatterns ||
    context.domains.some((domain) =>
      rule.domainPatterns?.some((pattern) => matchPattern(pattern, domain)),
    );

  const methodMatch =
    !rule.httpMethods ||
    (!!context.httpMethod && rule.httpMethods.includes(context.httpMethod.toUpperCase()));

  return operationMatch && capabilityMatch && agentMatch && pathMatch && domainMatch && methodMatch;
}

function sortRules(rules: PolicyRule[]): PolicyRule[] {
  return [...rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

function extractDomains(urls: string[] | undefined): string[] {
  return (urls ?? []).flatMap((url) => {
    try {
      return [new URL(url).hostname];
    } catch {
      return [];
    }
  });
}

export class PolicyEngine {
  explain(
    policy: PolicySet,
    operation: RegisteredOperation<any, any>,
    agentId: string,
    context: {
      paths?: string[];
      httpUrls?: string[];
      httpMethod?: string;
    },
  ): {
    evaluation: PolicyEvaluation;
    matchedRules: PolicyRule[];
  } {
    const applicable = [
      ...policy.defaults,
      ...(policy.agentOverrides?.find((override) => override.agentId === agentId)?.rules ?? []),
    ];

    const sorted = sortRules(applicable);
    const domains = extractDomains(context.httpUrls);
    const matched = sorted.filter((rule) => {
      const matchContext = {
        paths: context.paths ?? [],
        domains,
        ...(context.httpMethod ? { httpMethod: context.httpMethod } : {}),
      };

      return ruleMatches(rule, operation, agentId, matchContext);
    });

    const winner = matched[0];

    if (!winner) {
      return {
        evaluation: {
          decision: operation.metadata.approval?.defaultPolicy ?? "deny",
          matchedRuleIds: [],
          reason: "No matching rule",
        },
        matchedRules: [],
      };
    }

    return {
      evaluation: {
        decision: winner.effect,
        matchedRuleIds: matched.map((rule) => rule.id),
        reason: winner.description,
      },
      matchedRules: matched,
    };
  }

  evaluate(
    policy: PolicySet,
    operation: RegisteredOperation<any, any>,
    agentId: string,
    context: {
      paths?: string[];
      httpUrls?: string[];
      httpMethod?: string;
    },
  ): PolicyEvaluation {
    return this.explain(policy, operation, agentId, context).evaluation;
  }
}
