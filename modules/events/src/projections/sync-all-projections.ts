import type { WriteTransaction } from '@heynixie/storage';
import { DamagedRecordError } from '../log/damaged-record-error.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import { readEnvelopes, readSealedRecords } from '../log/read-envelope.ts';
import type { BoundProjection, EventEnvelope, KeyRing, ProjectionSync } from '../types.ts';
import { forgetInProjection } from './forget-in-projections.ts';
import { openReplayPayload } from './open-replay-payload.ts';
import { parseRecordedVersion } from './parse-recorded-version.ts';
import { ReplayError } from './replay-error.ts';

// Rebuilds each projection whose ledger row is missing, names another version or is marked stale,
// each in its own savepoint, and records the version and the kinds it rebuilt.
export async function syncAllProjections(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projections: readonly BoundProjection[],
): Promise<ProjectionSync> {
  const duplicate = findDuplicateProjection(projections);

  if (duplicate !== undefined) {
    return { kind: 'duplicate-projection', owner: duplicate.owner, name: duplicate.name };
  }

  stopTransactionMemory(tx);

  const rebuilt: { owner: string; name: string; throughSeq: number }[] = [];

  for (const projection of projections) {
    const recorded = await EVENTS_OWNER.toTables(tx)
      .selectFrom('events_projections')
      .select(['version', 'stale'])
      .where('owner', '=', projection.owner)
      .where('name', '=', projection.name)
      .executeTakeFirst();

    const isCurrent =
      recorded !== undefined &&
      recorded.stale === 0 &&
      parseRecordedVersion(recorded.version) === projection.version;

    if (!isCurrent) {
      try {
        const throughSeq = await tx.withSavepoint((inner) =>
          rebuildProjection(inner, keyRing, projection),
        );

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

function findDuplicateProjection(
  projections: readonly BoundProjection[],
): BoundProjection | undefined {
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
async function rebuildProjection(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: BoundProjection,
): Promise<number> {
  await projection.reset(tx);

  let throughSeq = 0;

  let page = await readReplayPage(tx, projection.kinds, throughSeq);

  while (page.length > 0) {
    for (const envelope of page) {
      await replayEvent(tx, keyRing, projection, envelope);

      throughSeq = envelope.seq;
    }

    page = await readReplayPage(tx, projection.kinds, throughSeq);
  }

  await EVENTS_OWNER.toTables(tx)
    .insertInto('events_projections')
    .values({
      owner: projection.owner,
      name: projection.name,
      version: String(projection.version),
      kinds: JSON.stringify(projection.kinds),
      stale: 0,
    })
    .onConflict((conflict) =>
      conflict.columns(['owner', 'name']).doUpdateSet((eb) => ({
        version: eb.ref('excluded.version'),
        kinds: eb.ref('excluded.kinds'),
        stale: 0,
      })),
    )
    .execute();

  return throughSeq;
}

const REPLAY_PAGE = 200;

export function readReplayPage(
  tx: WriteTransaction,
  kinds: readonly string[],
  afterSeq: number,
): Promise<EventEnvelope[]> {
  return readEnvelopes(tx, { afterSeq, limit: REPLAY_PAGE, subject: null, kinds });
}

async function replayEvent(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: BoundProjection,
  envelope: EventEnvelope,
): Promise<void> {
  const eventID = envelope.eventID;

  const records = await readSealedRecords(tx, [eventID]);

  const payload = openReplayPayload(keyRing, eventID, records.get(eventID));

  try {
    await (payload.kind === 'present'
      ? projection.apply(tx, { ...envelope, data: payload.payload })
      : forgetInProjection(tx, projection, envelope));
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);

    throw new ReplayError(envelope.eventID, cause);
  }
}
