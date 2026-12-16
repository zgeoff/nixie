import type { Sql } from '@heynixie/storage';
import { findRowField, getRowField } from '../log/get-row-field.ts';
import { readEnvelope, readEnvelopes, readPayloadOf } from '../log/read-envelope.ts';
import type { EventEnvelope, KeyRing, PayloadRead, Projection, ProjectionSync } from '../types.ts';

// Rebuilds each projection whose ledger row is missing or names another version, and calls forget on
// every other projection for the erasures recorded since its last sync, because an erasure made
// while it was not installed never reached it. Each projection works in its own savepoint.
export function syncAllProjections(
  sql: Sql,
  keyRing: KeyRing,
  projections: readonly Projection[],
): ProjectionSync {
  const duplicate = findDuplicateProjection(projections);

  if (duplicate !== undefined) {
    return { kind: 'duplicate-projection', owner: duplicate.owner, name: duplicate.name };
  }

  const rebuilt: { owner: string; name: string; throughSeq: number }[] = [];

  for (const projection of projections) {
    const recorded = sql.get(
      'SELECT version, forgot_through_seq FROM events_projections WHERE owner = ? AND name = ?',
      projection.owner,
      projection.name,
    );

    const recordedVersion =
      recorded === undefined ? null : findRowField(recorded, 'version', 'text');

    try {
      if (recorded === undefined || recordedVersion !== projection.version) {
        const throughSeq = sql.savepoint((inner) => rebuildProjection(inner, keyRing, projection));

        rebuilt.push({ owner: projection.owner, name: projection.name, throughSeq });
      } else {
        const forgotThroughSeq = getRowField(recorded, 'forgot_through_seq', 'integer');

        sql.savepoint((inner) => forgetLaterErasures(inner, projection, forgotThroughSeq));
      }
    } catch (error) {
      const eventID = error instanceof ReplayError ? error.eventID : null;
      const detail = error instanceof Error ? error.message : String(error);

      return { kind: 'failed', owner: projection.owner, name: projection.name, eventID, detail };
    }
  }

  return { kind: 'synced', rebuilt };
}

function findDuplicateProjection(projections: readonly Projection[]): Projection | undefined {
  const seen = new Set<string>();

  return projections.find((projection) => {
    const key = JSON.stringify([projection.owner, projection.name]);
    const repeated = seen.has(key);

    seen.add(key);

    return repeated;
  });
}

// Replays the projection's kinds in seq order: apply for a present event, forget for an erased one,
// so the rows match what the live path left.
function rebuildProjection(sql: Sql, keyRing: KeyRing, projection: Projection): number {
  projection.reset(sql);

  let throughSeq = 0;
  let page = readReplayPage(sql, projection, throughSeq);

  while (page.length > 0) {
    for (const envelope of page) {
      replayEvent(sql, keyRing, projection, envelope);

      throughSeq = envelope.seq;
    }

    page = readReplayPage(sql, projection, throughSeq);
  }

  sql.run(
    `INSERT INTO events_projections (owner, name, version, rebuilt_through_seq, forgot_through_seq)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (owner, name) DO UPDATE SET version = excluded.version,
       rebuilt_through_seq = excluded.rebuilt_through_seq, forgot_through_seq = excluded.forgot_through_seq`,
    projection.owner,
    projection.name,
    projection.version,
    throughSeq,
    readHeadSeq(sql),
  );

  return throughSeq;
}

const REPLAY_PAGE = 200;

function readReplayPage(
  sql: Sql,
  projection: Projection,
  afterSeq: number,
): ReturnType<typeof readEnvelopes> {
  if (projection.kinds.length === 0) {
    return [];
  }

  return readEnvelopes(sql, {
    afterSeq,
    limit: REPLAY_PAGE,
    subject: null,
    kinds: projection.kinds,
  });
}

function replayEvent(
  sql: Sql,
  keyRing: KeyRing,
  projection: Projection,
  envelope: EventEnvelope,
): void {
  let payload: PayloadRead;

  try {
    payload = readPayloadOf(sql, keyRing, envelope.eventID);
  } catch {
    throw new ReplayError(
      envelope.eventID,
      `payload could not be opened for event ${envelope.eventID}`,
    );
  }

  try {
    if (payload.kind === 'present') {
      projection.apply(sql, { ...envelope, data: payload.payload });
    } else {
      projection.forget(sql, envelope);
    }
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);

    throw new ReplayError(envelope.eventID, cause);
  }
}

function readHeadSeq(sql: Sql): number {
  const head = sql.get('SELECT MAX(seq) AS seq FROM events_log');

  return head === undefined ? 0 : (findRowField(head, 'seq', 'integer') ?? 0);
}

const ERASED_KIND = 'events.erased';

// Calls forget for each event of the projection's kinds that an erasure after the given seq named,
// then records the log's head, so the next sync starts there.
function forgetLaterErasures(sql: Sql, projection: Projection, afterSeq: number): void {
  const rows = sql.all(
    `SELECT reference.target_id AS event_id FROM events_references AS reference
     JOIN events_log AS erasure ON erasure.event_id = reference.event_id
     WHERE erasure.kind = ? AND erasure.seq > ? AND reference.role = 'erases'
     ORDER BY erasure.seq, reference.position`,
    ERASED_KIND,
    afterSeq,
  );

  for (const row of rows) {
    const envelope = readEnvelope(sql, getRowField(row, 'event_id', 'text'));

    if (envelope !== null && projection.kinds.includes(envelope.kind)) {
      try {
        projection.forget(sql, envelope);
      } catch (error) {
        const cause = error instanceof Error ? error.message : String(error);

        throw new ReplayError(envelope.eventID, cause);
      }
    }
  }

  sql.run(
    'UPDATE events_projections SET forgot_through_seq = ? WHERE owner = ? AND name = ?',
    readHeadSeq(sql),
    projection.owner,
    projection.name,
  );
}

class ReplayError extends Error {
  override readonly name = 'ReplayError';

  readonly eventID: string;

  constructor(eventID: string, message: string) {
    super(message);

    this.eventID = eventID;
  }
}
