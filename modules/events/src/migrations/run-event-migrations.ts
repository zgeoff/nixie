import type { WriteTransaction } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { sealBytes } from '../crypto/seal-bytes.ts';
import { isDamagedRecord } from '../log/damaged-record-error.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { isJsonObject } from '../log/find-draft-issue.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import type { SealedRecord } from '../log/read-envelope.ts';
import { openPayload, readSealedRecords } from '../log/read-envelope.ts';
import { readProjectionLedger } from '../projections/read-projection-ledger.ts';
import { readReplayPage } from '../projections/read-replay-page.ts';
import type {
  BoundProjection,
  EventContent,
  EventEnvelope,
  EventMigrationResult,
  JsonObject,
  KeyRing,
  OwnedEventMigrations,
} from '../types.ts';
import { readEventMigrationPlan } from './read-event-migration-plan.ts';
import type { EventMigrationStep } from './types.ts';

interface MigratedLog {
  readonly keyRing: KeyRing;
  readonly projections: readonly BoundProjection[];
  readonly migrations: readonly OwnedEventMigrations[];
}

// Runs each pending event migration over the whole log, in one savepoint that a refusal rolls back.
export async function runEventMigrations(
  tx: WriteTransaction,
  log: MigratedLog,
): Promise<EventMigrationResult> {
  const plan = await readEventMigrationPlan(tx, log.migrations);

  if (plan.kind === 'refused') {
    return plan;
  }

  try {
    await tx.withSavepoint(async (inner) => {
      for (const step of plan.steps) {
        await runStep(inner, log.keyRing, step);
      }

      const kinds = new Set(plan.steps.flatMap((step) => step.migration.kinds));

      await removeProjectionRecords(inner, log.projections, kinds);
    });
  } catch (error) {
    if (error instanceof EventMigrationError) {
      return { kind: 'refused', reason: 'failed', detail: error.message };
    }

    throw error;
  }

  return { kind: 'migrated', applied: plan.steps.map((step) => toStepName(step)) };
}

// Carries no cause, because the message of a cause can quote the event.
class EventMigrationError extends Error {
  override readonly name = 'EventMigrationError';

  constructor(step: EventMigrationStep, eventID: string, detail: string) {
    super(
      `the event migration ${toStepName(step)} stopped at event ${eventID}: ${detail}. Every event is as it was`,
    );
  }
}

async function runStep(
  tx: WriteTransaction,
  keyRing: KeyRing,
  step: EventMigrationStep,
): Promise<void> {
  const readPage = (afterSeq: number) =>
    openOrRefuse(step, () => readReplayPage(tx, step.migration.kinds, afterSeq));

  let throughSeq = 0;

  let page = await readPage(throughSeq);

  while (page.length > 0) {
    const records = await readSealedRecords(
      tx,
      page.map((envelope) => envelope.eventID),
    );

    for (const envelope of page) {
      const record = records.get(envelope.eventID);

      invariant(record !== undefined, 'an event of the page has a record');

      await migrateEvent(tx, keyRing, step, { envelope, record });

      throughSeq = envelope.seq;
    }

    page = await readPage(throughSeq);
  }

  await EVENTS_OWNER.toTables(tx)
    .insertInto('events_migrations')
    .values({ owner: step.owner, position: step.position, name: step.migration.name })
    .execute();
}

async function openOrRefuse<T>(step: EventMigrationStep, open: () => T | Promise<T>): Promise<T> {
  try {
    return await open();
  } catch (error) {
    throw isDamagedRecord(error)
      ? new EventMigrationError(step, error.eventID, 'nixie could not open it')
      : error;
  }
}

interface StoredEvent {
  readonly envelope: EventEnvelope;
  readonly record: SealedRecord;
}

async function migrateEvent(
  tx: WriteTransaction,
  keyRing: KeyRing,
  step: EventMigrationStep,
  stored: StoredEvent,
): Promise<void> {
  const envelope = stored.envelope;
  const record = stored.record;

  // Its clear fields are gone for good, and the mark that says so has to stay.
  if (envelope.isClearLost === true) {
    return;
  }

  const read = await openOrRefuse(step, () => openPayload(keyRing, record));

  const payload = read.kind === 'present' ? read.payload : null;
  const next = buildNextContent(step, envelope, payload);

  await EVENTS_OWNER.toTables(tx)
    .updateTable('events_log')
    .set({
      clear: JSON.stringify(next.clear),
      ...(next.payload === null ? {} : { payload: sealAgain(keyRing, record, next.payload) }),
    })
    .where('event_id', '=', envelope.eventID)
    .execute();
}

function buildNextContent(
  step: EventMigrationStep,
  envelope: EventEnvelope,
  payload: JsonObject | null,
): EventContent {
  let next;

  try {
    next = step.migration.up({ clear: envelope.clear, payload });
  } catch {
    throw new EventMigrationError(step, envelope.eventID, 'its up threw');
  }

  const clear: unknown = next.clear;
  const nextPayload: unknown = next.payload;

  if (!isJsonObject(clear)) {
    throw new EventMigrationError(
      step,
      envelope.eventID,
      'its up returned a clear that is no JSON object',
    );
  }

  if (payload === null && nextPayload === null) {
    return { clear, payload: null };
  }

  if (payload === null || !isJsonObject(nextPayload)) {
    throw new EventMigrationError(
      step,
      envelope.eventID,
      'its up must return a JSON object as the payload, or null for an erased event',
    );
  }

  return { clear, payload: nextPayload };
}

// Seals under the event's own key, so its attachments still open and an erasure still ends both.
function sealAgain(keyRing: KeyRing, record: SealedRecord, payload: JsonObject): Uint8Array {
  const row = record.row;

  invariant(row.key_id !== null && record.wrappedKey !== undefined, 'an opened event has its key');

  return sealBytes(
    keyRing.unwrap(row.key_id, record.wrappedKey),
    new TextEncoder().encode(JSON.stringify(payload)),
    buildSealContext(row.event_id, row.kind, { attachmentIDs: record.attachmentIDs }),
  );
}

// A sync rebuilds a projection that has no record whole. A stale mark would let it skip events. The
// record of a projection that isn't installed goes too, so it rebuilds when it returns.
async function removeProjectionRecords(
  tx: WriteTransaction,
  installed: readonly BoundProjection[],
  kinds: ReadonlySet<string>,
): Promise<void> {
  if (kinds.size === 0) {
    return;
  }

  stopTransactionMemory(tx);

  const recorded = await readProjectionLedger(tx);

  const listing = [...recorded, ...installed].filter((projection) =>
    projection.kinds.some((kind) => kinds.has(kind)),
  );

  for (const projection of listing) {
    await EVENTS_OWNER.toTables(tx)
      .deleteFrom('events_projections')
      .where('owner', '=', projection.owner)
      .where('name', '=', projection.name)
      .execute();
  }
}

function toStepName(step: EventMigrationStep): string {
  return `${step.owner}.${step.migration.name}`;
}
