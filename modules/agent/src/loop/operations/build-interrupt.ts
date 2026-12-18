import { done } from '@heynixie/kernel';
import type { FeatureKit, WiredTx } from '@heynixie/kernel';
import { z } from 'zod';
import { writeInterrupt } from '../turn/write-interrupt.ts';
import type { LoopScope } from '../types.ts';
import { THREAD_INPUT } from './thread-input.ts';

const INTERRUPTED = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('interrupted') }),
  z.strictObject({ kind: z.literal('idle') }),
]);

// Tells the threads service too, so a turn that waits to try again ends at once.
export type InterruptThread = (wired: WiredTx, threadID: string) => Promise<void>;

// Ends the thread's running turn.
export function buildInterrupt(
  kit: FeatureKit<LoopScope>,
  active: ReadonlyMap<string, AbortController>,
  interruptThread: InterruptThread,
) {
  return kit.operation({
    description: "Stops the thread's running turn, and any model request it is waiting on.",
    input: z.strictObject({ threadID: THREAD_INPUT }),
    output: INTERRUPTED,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Stop the running turn of ${input.threadID}`, fields: [] }),
    apply: async (tx, input) => {
      const isOpen = await writeInterrupt(tx, active, input.threadID);

      if (!isOpen) {
        return done({ kind: 'idle' as const });
      }

      await interruptThread(tx.wired, input.threadID);

      return done({ kind: 'interrupted' as const });
    },
  });
}
