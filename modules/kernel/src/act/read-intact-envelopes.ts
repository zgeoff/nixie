import { isDamagedRecord } from '@heynixie/events';
import type { EventEnvelope, EventLog, ReadTransaction } from '../core-tier/types.ts';

export interface IntactEnvelopes {
  readonly envelopes: readonly EventEnvelope[];
  readonly damagedIDs: readonly string[];
}

// The envelopes that open, and the events whose envelope does not. One damaged record fails a read
// of the whole batch, so only then does it read them one by one.
export async function readIntactEnvelopes(
  log: EventLog,
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<IntactEnvelopes> {
  try {
    const envelopes = await log.readEnvelopes(tx, eventIDs);

    return { envelopes: [...envelopes.values()], damagedIDs: [] };
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
  }

  const envelopes: EventEnvelope[] = [];
  const damagedIDs: string[] = [];

  for (const eventID of eventIDs) {
    const envelope = await readIntactEnvelope(log, tx, eventID);

    if (envelope === null) {
      damagedIDs.push(eventID);
    } else {
      envelopes.push(envelope);
    }
  }

  return { envelopes, damagedIDs };
}

// Null when the record is damaged. The caller read the ID from the log, so the event is there.
async function readIntactEnvelope(
  log: EventLog,
  tx: ReadTransaction,
  eventID: string,
): Promise<EventEnvelope | null> {
  try {
    return await log.readEnvelope(tx, eventID);
  } catch (error) {
    if (isDamagedRecord(error)) {
      return null;
    }

    throw error;
  }
}
