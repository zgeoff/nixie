import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import type { LoopScope } from '../types.ts';

// The thread's next turn opens a transcript of its own. What came before stays in the record, where
// it still reads, and a forget still erases it.
export async function writeFreshStart(tx: WriteTx<LoopScope>, threadID: string): Promise<void> {
  await appendLoopEvent(tx, threadID, LOOP_KINDS.cleared, {
    clear: { reason: 'fresh' },
    copies: [],
    payload: {},
  });
}
