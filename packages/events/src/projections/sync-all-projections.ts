import type { Sql } from '@heynixie/storage';
import { DamagedRecordError } from '../log/damaged-record-error.ts';
import { findRowField } from '../log/get-row-field.ts';
import { readEnvelopes, readPayloadOf } from '../log/read-envelope.ts';
import type { EventEnvelope, KeyRing, PayloadRead, Projection, ProjectionSync } from '../types.ts';

// Rebuilds each projection whose ledger row is missing, names another version or is marked stale,
// each in its own savepoint, and records the version and the kinds it rebuilt.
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
      'SELECT version, stale FROM events_projections WHERE owner = ? AND name = ?',
      projection.owner,
      projection.name,
    );

    const isCurrent =
      recorded !== undefined &&
      findRowField(recorded, 'version', 'text') === projection.version &&
      findRowField(recorded, 'stale', 'integer') === 0;

    if (!isCurrent) {
      try {
        const throughSeq = sql.savepoint((inner) => rebuildProjection(inner, keyRing, projection));

        rebuilt.push({ owner: projection.owner, name: projection.name, throughSeq });
      } catch (error) {
        const eventID =
          error instanceof ReplayError || error instanceof DamagedRecordError
            ? error.eventID
            : null;

        const detail = error instanceof Error ? error.message : String(error);

        return { kind: 'failed', owner: projection.owner, name: projection.name, eventID, detail };
      }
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
    `INSERT INTO events_projections (owner, name, version, kinds, stale) VALUES (?, ?, ?, ?, 0)
     ON CONFLICT (owner, name) DO UPDATE SET version = excluded.version, kinds = excluded.kinds,
       stale = 0`,
    projection.owner,
    projection.name,
    projection.version,
    JSON.stringify(projection.kinds),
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

class ReplayError extends Error {
  override readonly name = 'ReplayError';

  readonly eventID: string;

  constructor(eventID: string, message: string) {
    super(message);

    this.eventID = eventID;
  }
}
