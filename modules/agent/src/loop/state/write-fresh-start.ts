import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import type { LoopScope } from '../types.ts';

// The next turn starts fresh. Earlier turns stay readable until the transcript itself is erased.
export async function writeFreshStart(tx: WriteTx<LoopScope>, threadID: string): Promise<void> {
  await appendLoopEvent(tx, threadID, LOOP_KINDS.cleared, {
    clear: { reason: 'fresh' },
    payload: {},
  });
}
