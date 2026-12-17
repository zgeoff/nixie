import type { PolicyCall } from '../types.ts';

// How core calls a rule: with the input that the same operation's parse returned. Core reads what
// the rule returns as a decision, so it may return anything.
export type UntypedRule = (call: PolicyCall<unknown>) => unknown;

export type CollectedRules =
  | { readonly kind: 'collected'; readonly rules: ReadonlyMap<string, UntypedRule> }
  | { readonly kind: 'refused'; readonly issue: string };

// Reads the rule of each installed operation by name, so a rule the policy inherits, such as a class
// method, counts the same as its own property. Each rule runs with the policy as this.
export function collectRules(policy: object, operationNames: Iterable<string>): CollectedRules {
  const rules = new Map<string, UntypedRule>();

  for (const name of operationNames) {
    const rule: unknown = Reflect.get(policy, name);

    if (rule === undefined) {
      continue;
    }

    if (!isRule(rule)) {
      return { kind: 'refused', issue: `make the policy rule for ${name} a function` };
    }

    rules.set(name, (call) => rule.call(policy, call));
  }

  return { kind: 'collected', rules };
}

function isRule(value: unknown): value is UntypedRule {
  return typeof value === 'function';
}
