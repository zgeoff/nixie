import { isDeepStrictEqual } from 'node:util';
import type { RuleBody } from '../types.ts';
import { isEffectExplicit } from './is-effect-explicit.ts';

// Whether an allow rule still holds outside an agent's places: one of yours that names where the
// action goes or each thing it does.
export function isPlaceAllow(
  rule: RuleBody,
  effects: readonly string[],
  starterRules: readonly RuleBody[],
): boolean {
  const coversReach =
    Array.isArray(rule.impact?.destinations) ||
    effects.every((effect) => isEffectExplicit(rule, effect));

  if (!coversReach) {
    return false;
  }

  const terms = toRuleTerms(rule);

  return !starterRules.some((starter) => isDeepStrictEqual(terms, toRuleTerms(starter)));
}

function toRuleTerms(rule: RuleBody): Omit<RuleBody, 'name' | 'note'> {
  const { name: _name, note: _note, ...terms } = rule;

  return terms;
}
