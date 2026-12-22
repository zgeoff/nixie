import { ERASED_KIND, EVENTS_OWNER, isDamagedRecord, readByChunk } from '@heynixie/events';
import type { EventEnvelope } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { PAGE_SIZE } from './constants.ts';
import { pickErasedBy } from './pick-erased-by.ts';
import type { EventOutline, LogSource, LoggedEvent } from './types.ts';

interface PageRange {
  readonly afterSeq: number;
  readonly throughSeq: number;
}

// The next events of the log, oldest first, read in one transaction. A damaged event is among them,
// with only its outline when its envelope is what is damaged.
export function readLogPage(source: LogSource, range: PageRange): Promise<readonly LoggedEvent[]> {
  return source.store.withReadTransaction(async (tx) => {
    const outlines = await readOutlines(tx, range);

    const eventIDs = outlines.map((outline) => outline.eventID);

    const envelopes = await readWholeEnvelopes(source.log, tx, eventIDs);
    const payloads = await source.log.readPayloads(tx, eventIDs);

    const erasers = await readErasers(
      tx,
      [...envelopes.values()]
        .filter((envelope) => envelope.payload.kind === 'erased')
        .map((envelope) => envelope.eventID),
    );

    return outlines.map((outline) => {
      const envelope = envelopes.get(outline.eventID);

      return {
        outline,
        opened:
          envelope === undefined
            ? null
            : { envelope, payload: payloads.get(outline.eventID) ?? { kind: 'missing' } },
        erasedBy: pickErasedBy(erasers.get(outline.eventID)),
      };
    });
  });
}

async function readOutlines(
  tx: ReadTransaction,
  range: PageRange,
): Promise<readonly EventOutline[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select([
      'seq',
      'event_id',
      'at_ms',
      'kind',
      'origin',
      'actor_id',
      'subject_type',
      'subject_id',
    ])
    .where('seq', '>', range.afterSeq)
    .where('seq', '<=', range.throughSeq)
    .orderBy('seq')
    .limit(PAGE_SIZE)
    .execute();

  return rows.map((row) => ({
    seq: row.seq,
    eventID: row.event_id,
    atMs: row.at_ms,
    kind: row.kind,
    origin: row.origin,
    actorID: row.actor_id,
    subjectType: row.subject_type,
    subjectID: row.subject_id,
  }));
}

// Each envelope that opens, by its event ID. One damaged record fails a whole read, so the page is
// then read one event at a time.
async function readWholeEnvelopes(
  log: LogSource['log'],
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, EventEnvelope>> {
  const page = await readUnlessDamaged(log, tx, eventIDs);

  if (page !== null) {
    return page;
  }

  const whole = new Map<string, EventEnvelope>();

  for (const eventID of eventIDs) {
    const read = await readUnlessDamaged(log, tx, [eventID]);

    const envelope = read?.get(eventID);

    if (envelope !== undefined) {
      whole.set(eventID, envelope);
    }
  }

  return whole;
}

// null when one of the records is damaged. Any other failure, such as a closed store, still throws.
async function readUnlessDamaged(
  log: LogSource['log'],
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, EventEnvelope> | null> {
  try {
    return await log.readEnvelopes(tx, eventIDs);
  } catch (error) {
    if (isDamagedRecord(error)) {
      return null;
    }

    throw error;
  }
}

// Who erased each event, by its event ID, from the log's own record of the erasure. An event
// imported as erased has none.
async function readErasers(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await readByChunk(eventIDs, (chunk) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_references')
      .innerJoin('events_log', 'events_log.event_id', 'events_references.event_id')
      .select(['events_references.target_id', 'events_log.actor_id'])
      .where('events_references.target_type', '=', 'events.event')
      .where('events_references.target_id', 'in', chunk)
      .where('events_references.role', '=', 'erases')
      .where('events_log.kind', '=', ERASED_KIND)
      .execute(),
  );

  return new Map(rows.map((row) => [row.target_id, row.actor_id]));
}
