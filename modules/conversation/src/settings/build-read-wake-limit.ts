import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { ChatScope } from '../chat/types.ts';
import { WAKE_LIMIT_TIMES } from './constants.ts';
import { readWakeLimit } from './read-wake-limit.ts';
import type { WakeLimitSnapshot } from './types.ts';

export function buildReadWakeLimit(): Operation<
  ChatScope,
  Record<string, never>,
  WakeLimitSnapshot
> {
  return {
    toolName: 'threads_read_wake_limit',
    description: [
      'Returns how many times in a row agents may wake each other with messages.',
      'When times is 0, there is no limit.',
      'Use it to check the current limit before explaining why a message woke nobody.',
      'When isDamaged is true, nixie uses the default until the limit is set again with threads_set_wake_limit.',
    ].join(' '),
    input: z.strictObject({}),
    output: z.object({ times: WAKE_LIMIT_TIMES, isDamaged: z.boolean() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({
      sentence: 'Read how often in a row agents may wake each other',
      fields: [],
    }),
    apply: async (tx) => {
      const limit = await readWakeLimit(tx);

      return done(limit);
    },
  };
}
