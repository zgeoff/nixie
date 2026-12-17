import { done } from '@heynixie/kernel';
import type { FeatureKit } from '@heynixie/kernel';
import { z } from 'zod';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import { collectOpenTurn } from '../turn/pick-step.ts';
import type { LoopScope } from '../types.ts';
import { THREAD_INPUT } from './thread-input.ts';

const INTERRUPTED = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('interrupted') }),
  z.strictObject({ kind: z.literal('idle') }),
]);

// Ends the thread's running turn. The record holds even across a restart, and the abort after
// commit cuts a request already streaming; a request whose answer committed first keeps it.
export function buildInterrupt(
  kit: FeatureKit<LoopScope>,
  active: ReadonlyMap<string, AbortController>,
) {
  return kit.operation({
    description: "Stops the thread's running turn, and any model request it is waiting on.",
    input: z.strictObject({ threadID: THREAD_INPUT }),
    output: INTERRUPTED,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Stop the running turn of ${input.threadID}`, fields: [] }),
    apply: async (tx, input) => {
      const records = await readThreadRecords(tx, input.threadID);

      const turn = collectOpenTurn(records);

      if (turn === null) {
        return done({ kind: 'idle' as const });
      }

      await appendLoopEvent(tx, input.threadID, LOOP_KINDS.interrupt, {
        clear: { turnID: turn.turnID },
        payload: {},
      });

      tx.afterCommit(() => {
        active.get(input.threadID)?.abort();
      });

      return done({ kind: 'interrupted' as const });
    },
  });
}
