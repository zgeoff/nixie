import type { RuleBody, StoredRule } from '../types.ts';
import { isPlaceAllow } from './is-place-allow.ts';

// The rules that decide an action outside its agent's places, which only some allows survive.
export function collectScopedRules(
  rules: readonly StoredRule[],
  effects: readonly string[],
  starterRules: readonly RuleBody[],
): readonly StoredRule[] {
  return rules.filter((rule) => {
    const body = rule.body;

    return body?.ruling !== 'allow' || isPlaceAllow(body, effects, starterRules);
  });
}
