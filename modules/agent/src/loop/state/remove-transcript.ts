import type { WriteTx } from '@heynixie/kernel';
import { AGENT_THREAD_TYPE } from '../../constants.ts';
import type { LoopScope } from '../types.ts';

// Erases every loop record of the thread, as forgetting a task forgets its transcript.
export async function removeTranscript(tx: WriteTx<LoopScope>, threadID: string): Promise<void> {
  await tx.forget({ type: AGENT_THREAD_TYPE, id: threadID });
}
