import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TEXTS } from '../constants.ts';
import { readNumber } from '../state/read-number.ts';
import type { TextsScope } from '../types.ts';

const readNumberInput = z.strictObject({});
const readNumberOutput = z.object({ number: z.string() }).nullable();

export function buildReadNumber(): Operation<
  TextsScope,
  z.infer<typeof readNumberInput>,
  z.infer<typeof readNumberOutput>
> {
  return {
    description: "Returns the assistant's own phone number, or null while none is connected.",
    input: readNumberInput,
    output: readNumberOutput,
    impact: () => READS_TEXTS,
    describe: () => ({ sentence: 'Read which phone number is connected', fields: [] }),
    apply: async (tx) => {
      const connected = await readNumber(tx);

      const shown = connected === null ? null : { number: connected.number };

      return done(shown);
    },
  };
}
