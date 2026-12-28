import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { THREAD_KINDS, THREAD_SUBJECT } from './constants.ts';

export interface Publication {
  readonly threadID: string;
  readonly messageID: string;

  // The inbox whose record holds the words.
  readonly inboxID: string;
  readonly senderInboxID: string | null;
  readonly assignmentID: string | null;
  readonly turnID: string | null;
  readonly audience: 'members' | 'user';
  readonly readerIDs: readonly string[];
}

// Puts a message in a thread's history by reference, for the readers it names now.
export async function writePublication(
  tx: WriteTx<ChatScope>,
  publication: Publication,
): Promise<void> {
  const { threadID, readerIDs, ...clear } = publication;

  await tx.append({
    kind: THREAD_KINDS.published,
    subject: { type: THREAD_SUBJECT, id: threadID },
    clear: { ...clear, readerIDs: [...new Set(readerIDs)] },
  });
}
