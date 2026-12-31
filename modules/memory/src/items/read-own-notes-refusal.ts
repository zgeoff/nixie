import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryRefusal, MemoryScope, MemorySubject } from '../types.ts';

// A thread writes notes about the assistant only when it was given that. It holds for the subject
// before the change and after it, and on an approved card too, because the thread still asks.
export async function readOwnNotesRefusal(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  action: ActionOrigin,
  subjects: readonly MemorySubject[],
): Promise<MemoryRefusal | null> {
  const threadID = findAskingThread(action.cause);

  if (!subjects.includes('self') || parts.isOwner(action.actor) || threadID === null) {
    return null;
  }

  const isGranted = await parts.readOwnNotesGrant?.(tx.wired, threadID);

  return isGranted === true
    ? null
    : {
        kind: 'own-notes-not-allowed',
        message:
          'This thread may not write notes about yourself, whose subject is self. Leave the note out, or say in your reply what you would note.',
      };
}
