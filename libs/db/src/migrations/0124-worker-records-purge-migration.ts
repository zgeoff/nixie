import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { rebuildThreads } from '../database/rebuild-threads';
import { requireNoOrphans } from '../database/require-no-orphans';
import { requireNoProjectionOrphans } from '../database/require-no-projection-orphans';
import { rewriteTaskRunSpend } from '../database/rewrite-task-run-spend';
import { toChunks } from '../database/to-chunks';
import { withTriggersDropped } from '../database/with-triggers-dropped';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The key store is a separate database that a migration cannot reach, so the migration lists the
// key of each removed record in purged_record_keys, and the server deletes those keys at its next
// start. The release before reads the result, so the oldest reader stays.
export const workerRecordsPurgeMigration: Migration = {
  name: 'remove the records of worker runs, and list their keys for removal',
  up: async (tx) => {
    await sql`create table if not exists purged_record_keys (
      key_id text primary key
    ) strict`.execute(tx);

    const workers = await readWorkerRecords(tx);
    const meterReads = await readWorkerMeterReads(tx);

    if (workers.length === 0 && meterReads.length === 0) {
      return;
    }

    await withTriggersDropped(tx, async () => {
      const removed = [
        ...workers.map((record) => record.sequence),
        ...meterReads.map((read) => read.sequence),
      ];

      const keyIDs = await readKeyIDs(tx, removed);
      const forgets = await readForgetRecords(tx, removed);
      const erasures = await readErasureRecords(tx, removed, keyIDs);

      const removedSet = new Set([...removed, ...forgets, ...erasures]);

      const purgedKeyIDs = await readKeyIDs(tx, [...removedSet]);

      await writePurgedKeys(tx, purgedKeyIDs);
      await removeExpiredKeys(tx, purgedKeyIDs, removedSet);
      await requireNoOrphans(tx, removedSet);

      const newest = await readNewestRecord(tx);

      await removeRecords(tx, [...removedSet]);
      await writeSequenceHolder(tx, newest, removedSet.size);
      await removeWorkerLedgerRows(tx);

      await rewriteTaskRunSpend(tx, {
        charges: workers,
        readRunIDs: new Set(meterReads.map((read) => read.task_run_id)),
      });

      await rewriteTurnBuckets(
        tx,
        workers.filter((record) => record.kind === 'worker.turn_ended'),
      );

      await requireNoProjectionOrphans(tx, removedSet);
      await rebuildThreads(tx);
    });
  },
};

const workerKinds = [
  'worker.run_started',
  'worker.turn_ended',
  'worker.gateway_charged',
  'worker.run_ended',
];

const workerRecordSchema = z.object({
  sequence: z.number(),
  kind: z.string(),
  recorded_at: z.number(),
  thread: z.string().nullable(),
  task_run_id: z.string().nullable(),
  dollars: z.number().nullable(),
});

type WorkerRecord = z.output<typeof workerRecordSchema>;

function readWorkerRecords(tx: Transaction<unknown>): Promise<readonly WorkerRecord[]> {
  return readQueryRows(
    sql`select sequence, kind, recorded_at, thread,
        json_extract(payload, '$.taskRunID') as task_run_id,
        json_extract(payload, '$.dollars') as dollars
      from records
      where kind in (${sql.join(workerKinds)})
      order by sequence`,
    tx,
    workerRecordSchema,
  );
}

const meterReadSchema = z.object({ sequence: z.number(), task_run_id: z.string() });

type WorkerMeterRead = z.output<typeof meterReadSchema>;

// The reads that a worker run's meter wrote at its start and its end.
function readWorkerMeterReads(tx: Transaction<unknown>): Promise<readonly WorkerMeterRead[]> {
  return readQueryRows(
    sql`select sequence, json_extract(payload, '$.taskRunID') as task_run_id
      from records
      where kind = 'task.meter_read'
        and json_extract(payload, '$.reason') in ('worker_start', 'worker_end')
      order by sequence`,
    tx,
    meterReadSchema,
  );
}

async function readKeyIDs(
  tx: Transaction<unknown>,
  sequences: readonly number[],
): Promise<string[]> {
  const found: string[] = [];

  for (const chunk of toChunks(sequences)) {
    const rows = await readQueryRows(
      sql`select key_id from records
        where sequence in (${sql.join(chunk)}) and key_id is not null`,
      tx,
      z.object({ key_id: z.string() }),
    );

    found.push(...rows.map((row) => row.key_id));
  }

  return found;
}

const sequenceSchema = z.object({ sequence: z.number() });

// A forget of a removed record means nothing once the record is gone.
async function readForgetRecords(
  tx: Transaction<unknown>,
  removed: readonly number[],
): Promise<number[]> {
  const found: number[] = [];

  for (const chunk of toChunks(removed)) {
    const rows = await readQueryRows(
      sql`select sequence from records
        where kind in ('record.forget_started', 'record.forgotten')
          and json_extract(payload, '$.recordSequence') in (${sql.join(chunk)})`,
      tx,
      sequenceSchema,
    );

    found.push(...rows.map((row) => row.sequence));
  }

  return found;
}

const erasureStartSchema = z.object({
  erasure_id: z.string(),
  kind: z.string(),
  target_id: z.string(),
  parent_id: z.string().nullable(),
  key_ids: z.string().nullable(),
});

// The erasures that name only removed records: a record forget of one, with each erasure it
// started, and an expiry whose every key is a removed record's. Both records of each go.
async function readErasureRecords(
  tx: Transaction<unknown>,
  removed: readonly number[],
  removedKeyIDs: readonly string[],
): Promise<number[]> {
  const starts = await readQueryRows(
    sql`select json_extract(payload, '$.erasureID') as erasure_id,
        json_extract(payload, '$.kind') as kind,
        json_extract(payload, '$.targetID') as target_id,
        json_extract(payload, '$.parentID') as parent_id,
        json_extract(payload, '$.capture.keys.ids') as key_ids
      from records
      where kind = 'erasure.started'`,
    tx,
    erasureStartSchema,
  );

  const erasureIDs = collectRemovedErasureIDs(starts, removed, removedKeyIDs);
  const found: number[] = [];

  for (const chunk of toChunks([...erasureIDs])) {
    const rows = await readQueryRows(
      sql`select sequence from records
        where kind in ('erasure.started', 'erasure.finished')
          and json_extract(payload, '$.erasureID') in (${sql.join(chunk)})`,
      tx,
      sequenceSchema,
    );

    found.push(...rows.map((row) => row.sequence));
  }

  return found;
}

function collectRemovedErasureIDs(
  starts: readonly z.output<typeof erasureStartSchema>[],
  removed: readonly number[],
  removedKeyIDs: readonly string[],
): Set<string> {
  const targets = new Set(removed.map(String));
  const keys = new Set(removedKeyIDs);

  const erasureIDs = new Set(
    starts
      .filter((start) =>
        start.kind === 'expiry'
          ? isEveryKeyRemoved(start.key_ids, keys)
          : start.kind === 'record' && targets.has(start.target_id),
      )
      .map((start) => start.erasure_id),
  );

  for (let size = -1; size !== erasureIDs.size;) {
    size = erasureIDs.size;

    for (const start of starts) {
      if (start.parent_id !== null && erasureIDs.has(start.parent_id)) {
        erasureIDs.add(start.erasure_id);
      }
    }
  }

  return erasureIDs;
}

const keyIDsSchema = z.array(z.string());

function isEveryKeyRemoved(keyIDs: string | null, removed: ReadonlySet<string>): boolean {
  if (keyIDs === null) {
    return false;
  }

  const ids = keyIDsSchema.parse(JSON.parse(keyIDs));

  return ids.length > 0 && ids.every((id) => removed.has(id));
}

async function writePurgedKeys(tx: Transaction<unknown>, keyIDs: readonly string[]): Promise<void> {
  for (const chunk of toChunks(keyIDs)) {
    await sql`insert into purged_record_keys (key_id)
      values ${sql.join(chunk.map((keyID) => sql`(${keyID})`))}
      on conflict (key_id) do nothing`.execute(tx);
  }
}

// An expiry that named a removed record's key named a key that no record holds now, and an expiry
// whose records go takes its rows with it.
async function removeExpiredKeys(
  tx: Transaction<unknown>,
  keyIDs: readonly string[],
  removed: ReadonlySet<number>,
): Promise<void> {
  for (const chunk of toChunks(keyIDs)) {
    await sql`delete from expired_keys where key_id in (${sql.join(chunk)})`.execute(tx);
  }

  for (const chunk of toChunks([...removed])) {
    await sql`delete from expired_keys where started_sequence in (${sql.join(chunk)})`.execute(tx);
  }
}

const newestSchema = z.object({
  sequence: z.number(),
  recorded_at: z.number(),
  snapshot_hash: z.string(),
});

type NewestRecord = z.output<typeof newestSchema>;

async function readNewestRecord(tx: Transaction<unknown>): Promise<NewestRecord | null> {
  const rows = await readQueryRows(
    sql`select sequence, recorded_at, snapshot_hash from records order by sequence desc limit 1`,
    tx,
    newestSchema,
  );

  return rows[0] ?? null;
}

async function removeRecords(tx: Transaction<unknown>, removed: readonly number[]): Promise<void> {
  for (const chunk of toChunks(removed)) {
    await sql`delete from record_attachments where sequence in (${sql.join(chunk)})`.execute(tx);
    await sql`delete from projection_changes where sequence in (${sql.join(chunk)})`.execute(tx);
    await sql`delete from records where sequence in (${sql.join(chunk)})`.execute(tx);
  }
}

// SQLite gives a new record the sequence after the highest one left, so a purge that removed the
// newest record would hand its sequence to the next record, and a reader that had read past it
// would skip that record. A record in its place keeps the sequence taken.
async function writeSequenceHolder(
  tx: Transaction<unknown>,
  newest: NewestRecord | null,
  removedCount: number,
): Promise<void> {
  if (newest === null) {
    return;
  }

  const held = await readQueryRows(
    sql`select sequence from records where sequence = ${newest.sequence}`,
    tx,
    sequenceSchema,
  );

  if (held.length > 0) {
    return;
  }

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (${newest.sequence}, ${newest.recorded_at}, 'record.purged', ${newest.snapshot_hash},
      json_object('removedCount', ${removedCount}))`.execute(tx);
}

async function removeWorkerLedgerRows(tx: Transaction<unknown>): Promise<void> {
  await sql`delete from projection_changes
    where projection = 'spend_ledger' and row_key like 'worker\\_run:%' escape '\\'`.execute(tx);

  await sql`delete from spend_ledger where counter like 'worker\\_run:%' escape '\\'`.execute(tx);
}

const changeSchema = z.object({ sequence: z.number(), row: z.string() });

// A parse with named keys moves them ahead of the others, which would reorder a stored row.
const rowSchema = z.record(z.string(), z.unknown());

// A turn counts in its 15-minute bucket once a fold reaches it, so only the removed turns at or
// before the folded mark leave a bucket. Each kept change of a bucket loses the removed turns
// before it.
async function rewriteTurnBuckets(
  tx: Transaction<unknown>,
  turns: readonly WorkerRecord[],
): Promise<void> {
  const folded = await readQueryRows(
    sql`select through_sequence from spend_turns_folded where id = 1`,
    tx,
    z.object({ through_sequence: z.number() }),
  );

  const through = folded[0]?.through_sequence ?? 0;
  const buckets = collectTurnBuckets(turns.filter((turn) => turn.sequence <= through));

  for (const [bucket, sequences] of buckets) {
    await sql`update spend_turns set turns = turns - ${sequences.length}
      where bucket_start = ${bucket}`.execute(tx);

    await sql`delete from spend_turns where bucket_start = ${bucket} and turns <= 0`.execute(tx);

    const changes = await readQueryRows(
      sql`select sequence, row from projection_changes
        where projection = 'spend_turns' and row_key = ${String(bucket)} and row is not null`,
      tx,
      changeSchema,
    );

    for (const change of changes) {
      const row = rowSchema.parse(JSON.parse(change.row));
      const earlier = sequences.filter((sequence) => sequence < change.sequence).length;
      const counted = z.number().parse(row['turns']);
      const text = JSON.stringify({ ...row, turns: counted - earlier });

      await sql`update projection_changes set row = ${text}
        where sequence = ${change.sequence} and projection = 'spend_turns'
          and row_key = ${String(bucket)}`.execute(tx);
    }
  }
}

const spendBucketMs = 15 * 60 * 1000;

function collectTurnBuckets(turns: readonly WorkerRecord[]): Map<number, number[]> {
  const buckets = new Map<number, number[]>();

  for (const turn of turns) {
    const bucket = Math.floor(turn.recorded_at / spendBucketMs) * spendBucketMs;

    buckets.set(bucket, [...(buckets.get(bucket) ?? []), turn.sequence]);
  }

  return buckets;
}
