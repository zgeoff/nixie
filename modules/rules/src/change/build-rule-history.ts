import type { Operation, WiredReadPort } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { toShownRule } from '../callers/to-shown-rule.ts';
import { READ_IMPACT } from '../constants.ts';
import { historyOutputSchema, missingSchema, ruleIDSchema } from '../schema/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readRuleRef } from '../tables/read-rule-ref.ts';
import type { Callers } from '../types.ts';
import type { RuleItems } from './create-rule-items.ts';

const historyInputSchema = z.object({ rule: ruleIDSchema });

export function buildRuleHistory(
  items: Pick<RuleItems, 'history' | 'read'>,
  readCallers: WiredReadPort<[], Callers>,
): Operation<
  RulesScope,
  z.output<typeof historyInputSchema>,
  z.output<typeof historyOutputSchema>,
  z.output<typeof missingSchema>
> {
  return {
    description: 'Lists every version of one rule, oldest first.',
    input: historyInputSchema,
    output: historyOutputSchema,
    refusal: missingSchema,
    impact: () => READ_IMPACT,
    describe: (input) => ({ sentence: `Show the history of the rule ${input.rule}`, fields: [] }),
    apply: async (tx, input) => {
      const item = await readRuleRef(tx, input.rule);

      if (item === null) {
        return refuse({ code: 'missing' });
      }

      const callers = await readCallers(tx.wired);

      const versions = [];

      for (const head of await items.history(tx, item)) {
        const read = await items.read(tx, item, head.version);

        const body = read.kind === 'found' ? toShownRule(read.item.body, callers) : null;

        versions.push({ version: head.version, atMs: head.atMs, actorID: head.actorID, body });
      }

      return done(versions);
    },
  };
}
