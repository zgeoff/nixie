import { readQueryRows } from '@heynixie/db/database';
import type { Log } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildSentStepKey } from '../record/build-sent-step-key';
import { deliverySentCodec } from '../record/delivery-sent-codec';
import type { Delivery, Destination, Receipt } from '../types';
import { collectDueOccurrences } from './collect-due-occurrences';
import { readPendingDeliveries } from './read-pending-deliveries';
import { readReminderNote } from './read-reminder-note';

export interface DeliveryPass {
  // the keys the destination accepted and the pass recorded
  readonly sent: readonly string[];

  // the keys whose send failed; each stays pending for the next pass
  readonly failed: readonly string[];
}

// Sends each due occurrence, then records the answer: at least once, since a crash between the two
// resends the key and the destination answers 'repeat'. A failed send stays pending, and the pass
// goes on, so one refused key never holds back the others.
export async function runDeliveryPass(
  log: Log,
  destination: Destination,
  signal: AbortSignal,
): Promise<DeliveryPass> {
  const pending = await readPendingDeliveries(log.writer.db);

  const sent: string[] = [];
  const failed: string[] = [];

  for (const occurrence of collectDueOccurrences(pending, log.writer.clock.now())) {
    if (signal.aborted) {
      break;
    }

    const note = await readReminderNote(log.writer.db, occurrence.reminderHash);

    invariant(note !== null, `the takeover checked that ${occurrence.reminderHash} has a version`);

    const receipt = await readReceiptOrNull(
      destination,
      { key: occurrence.key, note, dueAt: occurrence.dueAt },
      signal,
    );

    if (receipt === null) {
      failed.push(occurrence.key);
      continue;
    }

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

  return { sent, failed };
}

// The destination's error can repeat the note, so the pass keeps no part of it.
async function readReceiptOrNull(
  destination: Destination,
  delivery: Delivery,
  signal: AbortSignal,
): Promise<Receipt | null> {
  try {
    return await destination.accept(delivery, signal);
  } catch {
    return null;
  }
}
