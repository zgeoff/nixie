import type { Received } from '@heynixie/agent';
import type { FileGiver, GiveFiles } from '@heynixie/files';
import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE, RECEIVED_KIND } from '../constants.ts';
import type { ConversationScope, ReceivedItem } from '../types.ts';

// Runs in the caller's transaction. A repeated key appends nothing and returns the first receipt,
// even after that message was forgotten. A file the sender or its named giver may not hand on is
// the sender's mistake, so it throws, and nothing of the message is delivered.
export async function receiveMessage(
  tx: WriteTx<ConversationScope>,
  sender: string,
  item: ReceivedItem,
  giveFiles: GiveFiles | null,
): Promise<Received> {
  const files = item.files ?? [];
  const isBlank = item.text.trim() === '' && files.length === 0;

  if (item.key === '' || isBlank) {
    throw new Error(
      `${sender} delivered an item with an empty key, or with neither text nor a file`,
    );
  }

  if (new Set(files).size !== files.length) {
    throw new Error(`${sender} delivered an item that names one file twice`);
  }

  const keyDigest = tx.fingerprint(item.key);

  const delivered = await tx.db
    .selectFrom('conversation_deliveries')
    .select('message_id')
    .where('sender', '=', sender)
    .where('key_digest', '=', keyDigest)
    .executeTakeFirst();

  if (delivered !== undefined) {
    return { kind: 'accepted', receipt: delivered.message_id };
  }

  const subject = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  await tx.append({
    kind: RECEIVED_KIND,
    subject,
    payload: files.length === 0 ? { text: item.text } : { text: item.text, files: [...files] },
    clear: { sender, keyDigest },
    references: item.source === undefined ? [] : [{ role: 'copies', target: item.source }],
  });

  const from: FileGiver =
    item.giver === undefined
      ? { kind: 'feature', name: sender }
      : { kind: 'action', action: { actor: item.giver.actor, cause: item.giver.cause } };

  await writeGivenFiles(tx, giveFiles, { sender, files, message: subject, from });

  return { kind: 'accepted', receipt: subject.id };
}

interface Giving {
  readonly sender: string;
  readonly files: readonly string[];
  readonly message: SubjectRef;
  readonly from: FileGiver;
}

async function writeGivenFiles(
  tx: WriteTx<ConversationScope>,
  giveFiles: GiveFiles | null,
  giving: Giving,
): Promise<void> {
  const [first] = giving.files;

  if (first === undefined) {
    return;
  }

  const refused =
    giveFiles === null
      ? { kind: 'no-file', fileID: first }
      : await giveFiles(tx.wired, {
          fileIDs: giving.files,
          threadID: CONVERSATION_THREAD_ID,
          message: giving.message,
          from: giving.from,
        });

  if (refused !== null) {
    throw new Error(
      `${giving.sender} delivered a message holding ${refused.fileID}, which it may not hand on (${refused.kind})`,
    );
  }
}
