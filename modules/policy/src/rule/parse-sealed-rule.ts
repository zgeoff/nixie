import { checkCondition } from '../condition/check-condition';
import type { Rule } from '../types';
import { ruleBodySchema, storedRuleBodySchema } from './rule-body-schema';

// No migration reaches a sealed body, so a reader treats null as an erased body. The condition
// check catches a body whose only retired name is a condition variable, which the schema passes.
export function parseSealedRule(
  value: unknown,
  use: 'approval' | 'history' = 'approval',
): Omit<Rule, 'id'> | null {
  const schema = use === 'history' ? storedRuleBodySchema : ruleBodySchema;
  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    return null;
  }

  const cel = parsed.data.cel;

  return cel === undefined || checkCondition({ cel, note: parsed.data.note }).ok
    ? parsed.data
    : null;
}
