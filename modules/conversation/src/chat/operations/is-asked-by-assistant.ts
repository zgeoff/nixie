import { findAskingThread } from '@heynixie/threads';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { AskedTx } from './types.ts';

// Whether the assistant asked for the action in its conversation, itself or through a script.
export function isAskedByAssistant(tx: Pick<AskedTx, 'action'>): boolean {
  return findAskingThread(tx.action.cause) === CONVERSATION_THREAD_ID;
}
