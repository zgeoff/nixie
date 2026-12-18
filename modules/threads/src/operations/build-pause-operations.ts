import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// threads.pause and threads.resume: the user's own hold on any thread, beside whatever else holds it.
export function buildPauseOperations() {
  return {
    'threads.pause': buildOperation('hold', {
      does: 'Pauses one thread after the turn it is in. It keeps its messages, questions and sends.',
      asks: 'Pause a thread.',
    }),
    'threads.resume': buildOperation('release', {
      does: 'Resumes a paused thread. A limit or a pause of all of nixie still stands.',
      asks: 'Resume a thread.',
    }),
  };
}

const input = z.object({ threadID: z.string() });
const refusal = z.object({ kind: z.literal('unknown-thread') });

type PauseOperation = Operation<ThreadsScope, z.infer<typeof input>, null, z.infer<typeof refusal>>;

interface PauseWords {
  readonly does: string;
  readonly asks: string;
}

function buildOperation(change: 'hold' | 'release', words: PauseWords): PauseOperation {
  return {
    description: words.does,
    input,
    output: z.null(),
    refusal,
    describeRefusal: () => 'There is no such thread.',
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: words.asks, fields: [] }),
    apply: async (tx, request) => {
      const thread = await readThreadRow(tx, request.threadID);

      if (thread === null) {
        return refuse({ kind: 'unknown-thread' as const });
      }

      await tx[change]({ type: THREAD_SUBJECT_TYPE, id: request.threadID }, 'paused');

      return done(null);
    },
  };
}
