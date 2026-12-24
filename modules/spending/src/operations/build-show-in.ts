import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_SPENDING } from '../constants.ts';
import { spendingSettings } from '../settings/spending-settings.ts';
import type { SpendingScope } from '../types.ts';

const showInInput = z.strictObject({
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/u, 'a currency has a code of three letters, such as EUR')
    .nullable()
    .describe('The code of a currency, such as EUR, or null for dollars alone.'),
});

const showInRefusal = z.strictObject({ kind: z.literal('no-rates') });

// Every figure of spending is in dollars, so they need no second one.
const DOLLARS = 'USD';

export function buildShowIn(
  hasRates: boolean,
): Operation<SpendingScope, z.infer<typeof showInInput>, null, z.infer<typeof showInRefusal>> {
  return {
    description: 'Shows each figure of spending in a second currency too, or stops.',
    input: showInInput,
    output: z.null(),
    refusal: showInRefusal,
    describeRefusal: () => 'This nixie keeps no exchange rates, so it shows dollars alone.',
    impact: () => CHANGES_SPENDING,
    describe: (input) => ({
      sentence:
        input.currency === null
          ? 'Show spending in dollars alone'
          : `Show spending in ${input.currency} too`,
      fields: [],
    }),
    apply: async (tx, input) => {
      if (!hasRates && input.currency !== null) {
        return refuse({ kind: 'no-rates' as const });
      }

      await spendingSettings.change(tx, {
        showIn: input.currency === DOLLARS ? null : input.currency,
      });

      return done(null);
    },
  };
}
