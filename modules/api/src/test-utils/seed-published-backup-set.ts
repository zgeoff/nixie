import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { sql } from 'kysely';

export interface PublishedBackupSet {
  readonly sequence: number;

  // the head of the log when the set's copy started
  readonly logHead: number;

  // when the repository received the set; the set holds no receipt time when left out
  readonly receivedAt?: number;
}

export async function seedPublishedBackupSet(
  writer: Writer,
  set: PublishedBackupSet,
): Promise<void> {
  await withWriteTransaction(writer, async (tx) => {
    await sql`insert into backup_sets (sequence, kind, state, log_head, staged_at, received_at)
      values (${set.sequence}, 'scheduled', 'published', ${set.logHead}, 1798761500000,
        ${set.receivedAt ?? null})`.execute(tx);
  });
}
