import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readMessageText } from './state/read-message-text.ts';
import { readPublications } from './state/read-publications.ts';
import type { ThreadParts } from './types.ts';

const MAX_SUBJECT = 80;

// The first line of the first message, which is empty once that is forgotten.
export async function readSubject(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  threadID: string,
): Promise<string> {
  const [first] = await readPublications(tx, { threadID, isOldestFirst: true, limit: 1 });

  if (first === undefined) {
    return '';
  }

  const text = await readMessageText(tx, parts, first.inbox_id, first.message_id);

  const [line = ''] = (text ?? '').trim().split('\n');

  return [...line].slice(0, MAX_SUBJECT).join('');
}
