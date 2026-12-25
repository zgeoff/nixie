import type { ApplyTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import type { ComputerScope } from '../types.ts';

// What every act of the desktop keeps with its send.
export const actIntent = {
  actionID: z.string(),

  // The thread that asked, or null when none did.
  threadID: z.string().nullable(),

  // Where the ask stands in the log, for an act that the user approved. Null for one that never
  // waited on a card.
  approvedSinceSeq: z.int().nullable(),
};

export type ActIntent = z.infer<z.ZodObject<typeof actIntent>>;

type ApplyingAction = Pick<
  ApplyTx<ComputerScope, unknown>['action'],
  'approvedBy' | 'cause' | 'id' | 'startedSeq'
>;

interface Applying {
  readonly action: ApplyingAction;
}

export function pickActIntent(tx: Applying): ActIntent {
  return {
    actionID: tx.action.id,
    threadID: findAskingThread(tx.action.cause),
    approvedSinceSeq: tx.action.approvedBy === null ? null : tx.action.startedSeq,
  };
}
