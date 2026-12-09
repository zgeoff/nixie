import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { rebuildThreads } from '../database/rebuild-threads';
import { requireNoOrphans } from '../database/require-no-orphans';
import { requireNoProjectionOrphans } from '../database/require-no-projection-orphans';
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

    await withTriggersDropped(tx, async () => {
      const workers = await readWorkerRecords(tx);
      const meterReads = await readWorkerMeterReads(tx);

      const removed = [
        ...workers.map((record) => record.sequence),
        ...meterReads.map((read) => read.sequence),
      ];

      if (removed.length === 0) {
        return;
      }

      const keyIDs = await readKeyIDs(tx, removed);
      const forgets = await readForgetRecords(tx, removed);
      const erasures = await readErasureRecords(tx, removed, keyIDs);

      const removedSet = new Set([...removed, ...forgets, ...erasures]);

      const purgedKeyIDs = await readKeyIDs(tx, [...removedSet]);

      await writePurgedKeys(tx, purgedKeyIDs);
      await removeExpiredKeys(tx, purgedKeyIDs, removedSet);
      await requireNoOrphans(tx, removedSet);

      const taskRunIDs = collectTaskRunIDs(workers, meterReads);
      const turns = workers.filter((record) => record.kind === 'worker.turn_ended');

      await removeRecords(tx, [...removedSet]);
      await removeKeptKeys(tx);
      await removeWorkerLedgerRows(tx);
      await rewriteTaskRunRows(tx, taskRunIDs, new Set(meterReads.map((read) => read.task_run_id)));
      await rewriteTurnBuckets(tx, turns);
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
  task_run_id: z.string().nullable(),
});

type WorkerRecord = z.output<typeof workerRecordSchema>;

function readWorkerRecords(tx: Transaction<unknown>): Promise<readonly WorkerRecord[]> {
  return readQueryRows(
    sql`select sequence, kind, recorded_at,
        json_extract(payload, '$.taskRunID') as task_run_id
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

function collectTaskRunIDs(
  workers: readonly WorkerRecord[],
  meterReads: readonly WorkerMeterRead[],
): string[] {
  const ids = [
    ...workers.flatMap((record) => (record.task_run_id === null ? [] : [record.task_run_id])),
    ...meterReads.map((read) => read.task_run_id),
  ];

  return [...new Set(ids)];
}

async function removeRecords(tx: Transaction<unknown>, removed: readonly number[]): Promise<void> {
  for (const chunk of toChunks(removed)) {
    await sql`delete from record_attachments where sequence in (${sql.join(chunk)})`.execute(tx);
    await sql`delete from projection_changes where sequence in (${sql.join(chunk)})`.execute(tx);
    await sql`delete from records where sequence in (${sql.join(chunk)})`.execute(tx);
  }
}

// Every record has a key of its own, so this keeps only a key that a kept record still holds.
async function removeKeptKeys(tx: Transaction<unknown>): Promise<void> {
  await sql`delete from purged_record_keys
    where key_id in (select key_id from records where key_id is not null)`.execute(tx);
}

async function removeWorkerLedgerRows(tx: Transaction<unknown>): Promise<void> {
  await sql`delete from projection_changes
    where projection = 'spend_ledger' and row_key like 'worker\\_run:%' escape '\\'`.execute(tx);

  await sql`delete from spend_ledger where counter like 'worker\\_run:%' escape '\\'`.execute(tx);
}

const readRowSchema = z.object({
  sequence: z.number(),
  sandbox: z.string(),
  reason: z.string(),
  count_micros: z.number(),
});

const changeSchema = z.object({ sequence: z.number(), row: z.string() });

// A parse with named keys moves them ahead of the others, which would reorder a stored row.
const rowSchema = z.record(z.string(), z.unknown());

// A task run's row holds the dollars of its reads alone, and each read's change holds the dollars
// of the reads up to it. The end of a task run with no read sets its row, which the migration keeps.
async function rewriteTaskRunRows(
  tx: Transaction<unknown>,
  taskRunIDs: readonly string[],
  readRunIDs: ReadonlySet<string>,
): Promise<void> {
  for (const taskRunID of taskRunIDs) {
    const ledgerKey = `task_run:${taskRunID}|micros:USD|none|`;

    const ledger = await readQueryRows(
      sql`select amount from spend_ledger where ledger_key = ${ledgerKey}`,
      tx,
      z.object({ amount: z.number() }),
    );

    const reads = await readQueryRows(
      sql`select sequence,
          json_extract(payload, '$.sandbox') as sandbox,
          json_extract(payload, '$.reason') as reason,
          json_extract(payload, '$.countMicros') as count_micros
        from records
        where kind = 'task.meter_read' and json_extract(payload, '$.taskRunID') = ${taskRunID}
        order by sequence`,
      tx,
      readRowSchema,
    );

    const changes = await readQueryRows(
      sql`select sequence, row from projection_changes
        where projection = 'spend_ledger' and row_key = ${ledgerKey} and row is not null`,
      tx,
      changeSchema,
    );

    if (ledger.length === 0 || (reads.length === 0 && !readRunIDs.has(taskRunID))) {
      continue;
    }

    await sql`update spend_ledger set amount = ${pickReadMicros(reads, Infinity)}
      where ledger_key = ${ledgerKey}`.execute(tx);

    const readSequences = new Set(reads.map((read) => read.sequence));

    for (const change of changes.filter((entry) => readSequences.has(entry.sequence))) {
      const row = rowSchema.parse(JSON.parse(change.row));
      const text = JSON.stringify({ ...row, amount: pickReadMicros(reads, change.sequence) });

      await sql`update projection_changes set row = ${text}
        where sequence = ${change.sequence} and projection = 'spend_ledger'
          and row_key = ${ledgerKey}`.execute(tx);
    }
  }
}

type TaskRunRead = z.output<typeof readRowSchema>;

// Per sandbox, the highest count less the count of its run_start read when that is its first read,
// summed over the reads up to the sequence.
function pickReadMicros(reads: readonly TaskRunRead[], throughSequence: number): number {
  const sandboxes = new Map<string, { baseMicros: number; lastMicros: number }>();

  for (const read of reads.filter((entry) => entry.sequence <= throughSequence)) {
    const held = sandboxes.get(read.sandbox);

    if (held === undefined) {
      const baseMicros = read.reason === 'run_start' ? read.count_micros : 0;

      sandboxes.set(read.sandbox, { baseMicros, lastMicros: read.count_micros });
    } else {
      held.lastMicros = Math.max(held.lastMicros, read.count_micros);
    }
  }

  let micros = 0;

  for (const held of sandboxes.values()) {
    micros += Math.max(0, held.lastMicros - held.baseMicros);
  }

  return micros;
}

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
