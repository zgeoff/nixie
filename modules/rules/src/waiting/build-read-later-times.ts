import type { Operation } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT } from '../constants.ts';
import { laterTimesSchema } from '../schema/constants.ts';
import type { LaterTimes } from '../schema/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';

const readLaterTimesInput = z.strictObject({});

// The times that a card offers when you put it off, as the distribution sets them.
export function buildReadLaterTimes(
  laterTimes: LaterTimes,
): Operation<RulesScope, z.output<typeof readLaterTimesInput>, LaterTimes> {
  return {
    description: 'Returns the times that a card offers when you put it off.',
    input: readLaterTimesInput,
    output: laterTimesSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Read the times a card offers when you put it off', fields: [] }),
    apply: () => Promise.resolve(done(laterTimes)),
  };
}
