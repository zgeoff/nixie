import type { WriteTransaction } from '@heynixie/storage';
import { isStoreFailure } from '@heynixie/storage';
import { match } from 'ts-pattern';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import type { SealedRecord } from '../log/read-envelope.ts';
import { readEnvelope, readSealedRecords } from '../log/read-envelope.ts';
import type { BoundProjection, EventEnvelope, KeyRing } from '../types.ts';
import { forgetInProjection } from './forget-in-projections.ts';
import { openReplayPayload } from './open-replay-payload.ts';
import { readReplayPage } from './read-replay-page.ts';
import { readRowPage } from './read-row-page.ts';
import { ReplayError } from './replay-error.ts';
import type { ReplayLog } from './types.ts';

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
  mode: ReplayLog | 'skipping',
): Promise<Rebuilt> {
  stopTransactionMemory(tx);

  const rebuilt = await match(mode)
    .with({ kind: 'whole' }, async (log) => ({
      throughSeq: await replayWhole(tx, keyRing, projection, log),
      skipped: null,
    }))
    .with('skipping', () => replaySkipping(tx, keyRing, projection))
    .exhaustive();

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
  log: ReplayLog,
): Promise<number> {
  await projection.reset(tx);

  if (projection.kinds.length === 0) {
    return 0;
  }

  // Probe after reset inside the projection's savepoint, so a read failure still names the projection.
  log.isEmpty ??=
    (await EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('seq')
      .limit(1)
      .executeTakeFirst()) === undefined;

  if (log.isEmpty) {
    return 0;
  }

  let throughSeq = 0;

  let page = await readReplayPage(tx, projection.kinds, throughSeq);

  while (page.length > 0) {
    const records = await readSealedRecords(
      tx,
      page.map((envelope) => envelope.eventID),
    );

    for (const envelope of page) {
      await replayEvent(tx, keyRing, projection, {
        envelope,
        record: records.get(envelope.eventID),
        forget: forgetInProjection,
      });

      throughSeq = envelope.seq;
    }

    page = await readReplayPage(tx, projection.kinds, throughSeq);
  }

  return throughSeq;
}

interface ReplayedEvent {
  readonly envelope: EventEnvelope;
  readonly record: SealedRecord | undefined;
  readonly forget: typeof forgetInProjection;
}

async function replayEvent(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: BoundProjection,
  replayed: ReplayedEvent,
): Promise<void> {
  const envelope = replayed.envelope;
  const payload = openReplayPayload(keyRing, envelope.eventID, replayed.record);

  try {
    await (payload.kind === 'present'
      ? projection.apply(tx, { ...envelope, data: payload.payload })
      : replayed.forget(tx, projection, envelope, true));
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
          const records = await readSealedRecords(inner, [row.event_id]);

          // Each fault counts here, also one over lost clear fields, so the mark says what is missing.
          await replayEvent(inner, keyRing, projection, {
            envelope,
            record: records.get(row.event_id),
            forget: (forgetTx) => projection.forget(forgetTx, envelope, true),
          });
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
