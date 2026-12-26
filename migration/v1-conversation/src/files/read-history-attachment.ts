import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';

// The bytes of one attachment of an imported v1 record, by its position there. Throws when the
// history holds the record but not the attachment, which only damage leaves.
export async function readHistoryAttachment(
  tx: ReadTransaction,
  log: EventLog,
  eventID: string,
  position: number,
): Promise<Uint8Array> {
  const read = await log.readAttachment(tx, `${eventID}:${String(position)}`);

  if (read.kind !== 'present') {
    throw new Error(`attachment ${String(position)} of history event ${eventID} is ${read.kind}`);
  }

  return read.bytes;
}
