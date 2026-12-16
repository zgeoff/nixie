import { readQueryRows } from '@heynixie/db/database';
import type { Log } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildSentStepKey } from '../record/build-sent-step-key';
import { deliverySentCodec } from '../record/delivery-sent-codec';
import type { Destination } from '../types';
import { collectDueOccurrences } from './collect-due-occurrences';
import { readPendingDeliveries } from './read-pending-deliveries';
import { readReminderNote } from './read-reminder-note';

// Hands each due occurrence to the destination, then records the answer. The send is at least once:
// a crash between the two sends the same key again on the next pass, and the destination answers
// 'repeat'. Returns the keys it recorded.
export async function runDeliveryPass(
  log: Log,
  destination: Destination,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const pending = await readPendingDeliveries(log.writer.db);

  const sent: string[] = [];

  for (const occurrence of collectDueOccurrences(pending, log.writer.clock.now())) {
    if (signal.aborted) {
      break;
    }

    const note = await readReminderNote(log.writer.db, occurrence.reminderHash);

    invariant(note !== null, `the takeover checked that ${occurrence.reminderHash} has a version`);

    const receipt = await destination.accept(
      { key: occurrence.key, note, dueAt: occurrence.dueAt },
      signal,
    );

    await withWriteTransaction(log.writer, async (tx) => {
      const [head] = await readQueryRows(
        sql`select snapshot_hash from records order by sequence desc limit 1`,
        tx,
        z.object({ snapshot_hash: z.string() }),
      );

      invariant(head !== undefined, 'a working copy holds its handoff record');

      const snapshotHash = head.snapshot_hash;

      await writeRecordsInTransaction(tx, log, [
        {
          kind: deliverySentCodec.kind,
          definitions: { snapshotHash },
          stepKey: buildSentStepKey(occurrence.key),
          payload: deliverySentCodec.encode({ key: occurrence.key, receipt }),
        },
      ]);
    });

    sent.push(occurrence.key);
  }

  return sent;
}
