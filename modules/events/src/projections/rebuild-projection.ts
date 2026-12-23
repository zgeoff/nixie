import type { WriteTransaction } from '@heynixie/storage';
import { isStoreFailure } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import { readEnvelope, readEnvelopes, readSealedRecords } from '../log/read-envelope.ts';
import type { BoundProjection, EventEnvelope, KeyRing } from '../types.ts';
import { forgetInProjection } from './forget-in-projections.ts';
import { openReplayPayload } from './open-replay-payload.ts';
import { ReplayError } from './replay-error.ts';

export interface Rebuilt {
  readonly throughSeq: number;

  // Why the first event was skipped, or null when none was.
  readonly skipped: string | null;
}

// Replays the projection's kinds in seq order: apply for a present event, forget for an erased one,
// so the rows match what the live path left. whole throws at the first event it can't replay.
// skipping leaves each such event out, and keeps the projection marked for the next start.
export async function rebuildProjection(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: BoundProjection,
  mode: 'whole' | 'skipping',
): Promise<Rebuilt> {
  stopTransactionMemory(tx);

  const rebuilt =
    mode === 'whole'
      ? { throughSeq: await replayWhole(tx, keyRing, projection), skipped: null }
      : await replaySkipping(tx, keyRing, projection);

  await EVENTS_OWNER.toTables(tx)
    .insertInto('events_projections')
    .values({
      owner: projection.owner,
      name: projection.name,
      version: String(projection.version),
      kinds: JSON.stringify(projection.kinds),
      stale: rebuilt.skipped === null ? 0 : 1,
    })
    .onConflict((conflict) =>
      conflict.columns(['owner', 'name']).doUpdateSet((eb) => ({
        version: eb.ref('excluded.version'),
        kinds: eb.ref('excluded.kinds'),
        stale: eb.ref('excluded.stale'),
      })),
    )
    .execute();

  return rebuilt;
}

async function replayWhole(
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

  return throughSeq;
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

    throw new ReplayError(envelope.eventID, cause, { cause: error });
  }
}

async function replaySkipping(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: BoundProjection,
): Promise<Rebuilt> {
  let skipped: string | null = null;
  let throughSeq = 0;

  const run = async (work: (inner: WriteTransaction) => Promise<void>): Promise<void> => {
    try {
      await tx.withSavepoint(work);
    } catch (error) {
      if (isStoreFailure(readCause(error))) {
        throw error;
      }

      skipped ??= error instanceof Error ? error.message : String(error);
    }
  };

  await run((inner) => projection.reset(inner));

  // Rows that can't be cleared would clash with the replay, so they stay until a start clears them.
  if (skipped !== null) {
    return { throughSeq, skipped };
  }

  let page = await readRowPage(tx, projection.kinds, throughSeq);

  while (page.length > 0) {
    for (const row of page) {
      await run(async (inner) => {
        const envelope = await readEnvelope(inner, row.event_id);

        if (envelope !== null) {
          await replayEvent(inner, keyRing, projection, envelope);
        }
      });

      throughSeq = row.seq;
    }

    page = await readRowPage(tx, projection.kinds, throughSeq);
  }

  return { throughSeq, skipped };
}

function readCause(error: unknown): unknown {
  return error instanceof ReplayError && error.cause !== undefined ? error.cause : error;
}

const REPLAY_PAGE = 200;

// Reads no envelope, so one damaged record fails no page.
async function readRowPage(
  tx: WriteTransaction,
  kinds: readonly string[],
  afterSeq: number,
): Promise<readonly { readonly event_id: string; readonly seq: number }[]> {
  if (kinds.length === 0) {
    return [];
  }

  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select(['event_id', 'seq'])
    .where('seq', '>', afterSeq)
    .where('kind', 'in', kinds)
    .orderBy('seq')
    .limit(REPLAY_PAGE)
    .execute();

  return rows;
}

export function readReplayPage(
  tx: WriteTransaction,
  kinds: readonly string[],
  afterSeq: number,
): Promise<EventEnvelope[]> {
  return readEnvelopes(tx, { afterSeq, limit: REPLAY_PAGE, subject: null, kinds });
}
