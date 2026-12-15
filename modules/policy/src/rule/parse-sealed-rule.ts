import { checkCondition } from '../condition/check-condition';
import type { Rule } from '../types';
import { storedRuleBodySchema } from './rule-body-schema';

// Keep older cards readable without letting a pending approval install a retired effect.
export function hasRetiredEffect(rule: Omit<Rule, 'id'>): boolean {
  return (
    rule.effects?.includes('note') === true ||
    rule.except?.some((block) => block.effects?.includes('note') === true) === true
  );
}

// No migration reaches a sealed body, so a reader treats null as an erased body. The condition
// check catches a body whose only retired name is a condition variable, which the schema passes.
export function parseSealedRule(value: unknown): Omit<Rule, 'id'> | null {
  const parsed = storedRuleBodySchema.safeParse(value);

  if (!parsed.success) {
    return null;
  }

  const cel = parsed.data.cel;

  return cel === undefined || checkCondition({ cel, note: parsed.data.note }).ok
    ? parsed.data
    : null;
}
