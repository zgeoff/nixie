import type { Decision, Policy } from '@heynixie/core';

// A fixed decision per operation, keyed 'feature.operation'; describe lookups need no rule.
export function fixedPolicy(rules: Record<string, Decision>, fallback: Decision = 'deny'): Policy {
  return (attempt) => {
    const decision = rules[attempt.operation] ?? fallback;

    return { decision, reason: `fixed rule for ${attempt.operation}: ${decision}` };
  };
}
