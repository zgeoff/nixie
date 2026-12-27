import { done } from '@heynixie/kernel';
import type { FeatureKit, WiredTx } from '@heynixie/kernel';
import { z } from 'zod';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
import { collectOpenTurn } from '../turn/pick-step.ts';
import { writeInterrupt } from '../turn/write-interrupt.ts';
import type { LoopScope } from '../types.ts';
import { THREAD_INPUT } from './thread-input.ts';

const INTERRUPTED = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('interrupted') }),
  z.strictObject({ kind: z.literal('idle') }),
]);

// Hands an interrupt to the feature whose thread it is, or returns false when no feature here
// opened it.
export type PassInterrupt = (wired: WiredTx, threadID: string) => Promise<boolean>;

// Ends the thread's running turn, through the feature that opened the thread when one here did.
export function buildInterrupt(
  kit: FeatureKit<LoopScope>,
  active: ReadonlyMap<string, AbortController>,
  passInterrupt: PassInterrupt,
) {
  return kit.operation({
    description: "Stops the thread's running turn, and any model request it is waiting on.",
    input: z.strictObject({ threadID: THREAD_INPUT }),
    output: INTERRUPTED,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Stop the running turn of ${input.threadID}`, fields: [] }),
    apply: async (tx, input) => {
      const records = await readRecordsSince(tx, input.threadID, LOOP_KINDS.turnEnded);

      if (collectOpenTurn(records) === null) {
        return done({ kind: 'idle' as const });
      }

      const isPassed = await passInterrupt(tx.wired, input.threadID);

      if (!isPassed) {
        await writeInterrupt(tx, active, input.threadID);
      }

      return done({ kind: 'interrupted' as const });
    },
  });
}
