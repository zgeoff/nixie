import type { PolicyCall } from '../types.ts';

// How core calls a rule: with the input that the same operation's parse returned. Core reads what
// the rule returns as a decision, so it may return anything.
export type UntypedRule = (call: PolicyCall<unknown>) => unknown;

export type CollectedRules =
  | { readonly kind: 'collected'; readonly rules: ReadonlyMap<string, UntypedRule> }
  | { readonly kind: 'refused'; readonly issue: string };

export function collectRules(policy: object): CollectedRules {
  const rules = new Map<string, UntypedRule>();

  const entries: [string, unknown][] = Object.entries(policy);

  for (const [name, rule] of entries) {
    if (rule === undefined) {
      continue;
    }

    if (!isRule(rule)) {
      return { kind: 'refused', issue: `make the policy rule for ${name} a function` };
    }

    rules.set(name, rule);
  }

  return { kind: 'collected', rules };
}

function isRule(value: unknown): value is UntypedRule {
  return typeof value === 'function';
}
