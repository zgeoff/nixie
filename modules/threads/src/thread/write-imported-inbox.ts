import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { writeImportedWait } from '../triggers/write-imported-wait.ts';
import type { ThreadsScope } from '../types.ts';
import { readOwnThread } from './read-own-thread.ts';

export interface ImportedInbox {
  readonly inboxID: string;
  readonly sourceFeature: string;
  readonly membership: SubjectRef;
}

export async function writeImportedInbox(
  tx: WriteTx<ThreadsScope>,
  input: ImportedInbox,
): Promise<void> {
  const [feature] = input.membership.type.split('.');

  invariant(feature !== undefined && feature !== input.sourceFeature, 'name the new inbox owner');

  await readOwnThread(tx, input.sourceFeature, input.inboxID);

  await tx.append({
    kind: THREAD_KINDS.imported,
    subject: { type: THREAD_SUBJECT_TYPE, id: input.inboxID },
    references: [{ role: 'for', target: input.membership }],
    clear: {
      feature,
      membership: { type: input.membership.type, id: input.membership.id },
    },
  });

  const waits = await tx.db
    .selectFrom('threads_waits')
    .select('wait_id')
    .where('thread_id', '=', input.inboxID)
    .where('owner', '=', 'thread')
    .where('is_forgotten', '=', 0)
    .orderBy('wait_id')
    .execute();

  for (const wait of waits) {
    await writeImportedWait(tx, { waitID: wait.wait_id, inboxID: input.inboxID });
  }
}
