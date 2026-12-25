import type { ApplyTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import type { ComputerScope } from '../types.ts';

// What every act of the desktop keeps with its send.
export const actIntent = {
  actionID: z.string(),

  // The thread that asked, or null when none did.
  threadID: z.string().nullable(),

  // Where the ask stands in the log.
  askedSinceSeq: z.int(),
};

export type ActIntent = z.infer<z.ZodObject<typeof actIntent>>;

interface Applying {
  readonly action: Pick<ApplyTx<ComputerScope, unknown>['action'], 'cause' | 'id' | 'startedSeq'>;
}

export function pickActIntent(tx: Applying): ActIntent {
  return {
    actionID: tx.action.id,
    threadID: findAskingThread(tx.action.cause),
    askedSinceSeq: tx.action.startedSeq,
  };
}
