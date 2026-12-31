import { done, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { readKeptMessage } from '../../ordinary/read-kept-message.ts';
import type { Forgotten } from '../schema/forget-input.ts';
import type { ChatScope } from '../types.ts';
import type { ChatThread } from './types.ts';

export async function writeMessageForgotten(
  chat: ChatThread,
  tx: WriteTx<ChatScope>,
  messageID: string,
) {
  const kept = await readKeptMessage(tx, messageID, chat.readRecord);

  if (kept === null) {
    return refuse({ kind: 'not-found' } as const);
  }

  const forgotten = await chat.forgetMessage(tx.wired, kept.threadID, messageID);

  if (forgotten.kind !== 'forgotten') {
    return refuse(forgotten);
  }

  return done<Forgotten>({
    kind: 'forgotten',
  });
}
