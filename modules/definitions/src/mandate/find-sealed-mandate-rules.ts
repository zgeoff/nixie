import type { Rule } from '@heynixie/policy/rules';
import { parseRule, parseSealedRule } from '@heynixie/policy/rules';
import { z } from 'zod';

const storedRuleSchema = z.looseObject({ id: z.string() });

// The rules a mandate proposal sealed, or null when one is a rule this release no longer reads,
// such as one in a retired name. Each reader treats null as it treats an erased mandate.
export function findSealedMandateRules(
  rules: readonly unknown[],
  use: 'approval' | 'history',
): readonly Rule[] | null {
  const isEveryReadable = rules.every((stored) => {
    const parsed = storedRuleSchema.safeParse(stored);

    if (!parsed.success) {
      return false;
    }

    const { id: _id, ...body } = parsed.data;

    return parseSealedRule(body, use) !== null;
  });

  return isEveryReadable ? rules.map((stored) => parseRule(stored)) : null;
}
