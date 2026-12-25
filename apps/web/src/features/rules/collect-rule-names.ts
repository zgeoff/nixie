import type { ListedRule } from './types.ts';

// The name of each rule that opens, by its short ID.
export function collectRuleNames(rules: readonly ListedRule[]): ReadonlyMap<string, string> {
  return new Map(
    rules.flatMap((rule) => (rule.body === null ? [] : [[rule.rule, rule.body.name] as const])),
  );
}
