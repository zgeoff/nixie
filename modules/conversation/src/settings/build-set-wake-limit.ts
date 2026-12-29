import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ChatScope } from '../chat/types.ts';
import { WAKE_LIMIT_TIMES } from './constants.ts';
import { wakeLimitSettings } from './wake-limit-settings.ts';

const input = z.strictObject({
  times: WAKE_LIMIT_TIMES.describe(
    'How many times in a row agents may wake each other. Give a whole number, such as 20, or 0 for no limit.',
  ),
});

export function buildSetWakeLimit(): Operation<ChatScope, z.infer<typeof input>, null> {
  return {
    toolName: 'threads_set_wake_limit',
    description: [
      'Sets how many times in a row agents may wake each other with messages.',
      'Use it when {{ owner.name }} wants to change the limit or set it again after damage.',
      'To check what is in effect, use threads_read_wake_limit.',
    ].join(' '),
    input,
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (request) => ({
      sentence: 'Set how often in a row agents may wake each other',
      fields: [{ label: 'Times', value: request.times === 0 ? 'No limit' : String(request.times) }],
    }),
    apply: async (tx, request) => {
      const isWhole = await tx.readIsWhole([wakeLimitSettings.projection.name]);

      const changed = await wakeLimitSettings.change(tx, {
        times: request.times,
        isImportedDamaged: false,
        isSetAgain: !isWhole,
      });

      invariant(changed.kind !== 'invalid', 'the requested limit fits the wake limit setting');

      return done(null);
    },
  };
}
