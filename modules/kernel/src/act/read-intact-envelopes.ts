import { isDamagedRecord } from '@heynixie/events';
import type { EventEnvelope, EventLog, ReadTransaction } from '../core-tier/types.ts';

export interface IntactEnvelopes {
  readonly envelopes: readonly EventEnvelope[];
  readonly damagedIDs: readonly string[];
}

// The envelopes that open, and the events whose envelope does not. An ID the log doesn't hold is in
// neither. One damaged record fails a read of the whole batch, so only then does it read them one
// by one.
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
    const envelope = await readEnvelopeOrDamage(log, tx, eventID);

    if (envelope === 'damaged') {
      damagedIDs.push(eventID);
    } else if (envelope !== null) {
      envelopes.push(envelope);
    }
  }

  return { envelopes, damagedIDs };
}

// Null when the log doesn't hold the event.
async function readEnvelopeOrDamage(
  log: EventLog,
  tx: ReadTransaction,
  eventID: string,
): Promise<EventEnvelope | 'damaged' | null> {
  try {
    return await log.readEnvelope(tx, eventID);
  } catch (error) {
    if (isDamagedRecord(error)) {
      return 'damaged';
    }

    throw error;
  }
}
