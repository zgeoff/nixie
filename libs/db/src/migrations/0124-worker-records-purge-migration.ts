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

    const workers = await readWorkerRecords(tx);
    const meterReads = await readWorkerMeterReads(tx);

    if (workers.length === 0 && meterReads.length === 0) {
      return;
    }

    await withTriggersDropped(tx, async () => {
      await rewriteWorkerMeterReads(tx);

      const removed = workers.map((record) => record.sequence);

      const keyIDs = await readKeyIDs(tx, removed);
      const forgets = await readForgetRecords(tx, removed, keyIDs);
      const erasures = await readErasureRecords(tx, [...removed, ...forgets], keyIDs);

      const removedSet = new Set([...removed, ...forgets, ...erasures]);

      const purgedKeyIDs = await readKeyIDs(tx, [...removedSet]);

      await writePurgedKeys(tx, purgedKeyIDs);
      await removeExpiredKeys(tx, purgedKeyIDs, removedSet);
      await requireNoOrphans(tx, removedSet);

      const newest = await readNewestRecord(tx);

      await removeRecords(tx, [...removedSet]);
      await writeSequenceHolder(tx, newest, removedSet.size);
      await removeWorkerLedgerRows(tx);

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
});

type WorkerRecord = z.output<typeof workerRecordSchema>;

function readWorkerRecords(tx: Transaction<unknown>): Promise<readonly WorkerRecord[]> {
  return readQueryRows(
    sql`select sequence, kind, recorded_at
      from records
      where kind in (${sql.join(workerKinds)})
      order by sequence`,
    tx,
    workerRecordSchema,
  );
}

const sequenceSchema = z.object({ sequence: z.number() });

// The reads that a worker run's meter wrote at its start and its end. Each holds the count of its
// task run's own sandbox, so it stays as an ordinary read of that sandbox.
function readWorkerMeterReads(
  tx: Transaction<unknown>,
): Promise<readonly z.output<typeof sequenceSchema>[]> {
  return readQueryRows(
    sql`select sequence
      from records
      where kind = 'task.meter_read'
        and json_extract(payload, '$.reason') in ('worker_start', 'worker_end')
      order by sequence`,
    tx,
    sequenceSchema,
  );
}

// The 2 reasons that count a sandbox like any read after its first, as a worker run's read did.
async function rewriteWorkerMeterReads(tx: Transaction<unknown>): Promise<void> {
  await sql`update records
    set payload = json_set(payload, '$.reason',
      iif(json_extract(payload, '$.reason') = 'worker_start', 'step_start', 'step_end'))
    where kind = 'task.meter_read'
      and json_extract(payload, '$.reason') in ('worker_start', 'worker_end')`.execute(tx);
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

const payloadRowSchema = z.object({ sequence: z.number(), payload: z.string() });

const forgetSchema = z.object({
  recordSequence: z.number(),
  startCallSequences: z.array(z.number()).default([]),
  cascadeKeyIDs: z.array(z.string()).default([]),
});

const forgetRowSchema = payloadRowSchema.extend({ kind: z.string() });

const unfinishedRemedy =
  'Start the previous release once so the forget finishes, then upgrade again.';

interface StoredForget {
  readonly sequence: number;
  readonly kind: string;
  readonly forget: z.output<typeof forgetSchema>;
}

// A forget of a removed record means nothing once the record is gone. One that has not finished,
// or that also reaches a kept record or key, still has work to do, so the migration stops.
async function readForgetRecords(
  tx: Transaction<unknown>,
  removed: readonly number[],
  removedKeyIDs: readonly string[],
): Promise<number[]> {
  const forgets: StoredForget[] = [];

  for (const chunk of toChunks(removed)) {
    const rows = await readQueryRows(
      sql`select sequence, kind, payload from records
        where kind in ('record.forget_started', 'record.forgotten')
          and json_extract(payload, '$.recordSequence') in (${sql.join(chunk)})`,
      tx,
      forgetRowSchema,
    );

    forgets.push(
      ...rows.map((row) => ({
        sequence: row.sequence,
        kind: row.kind,
        forget: forgetSchema.parse(JSON.parse(row.payload)),
      })),
    );
  }

  const erasureTargets = await readQueryRows(
    sql`select json_extract(payload, '$.targetID') as target_id from records
      where kind = 'erasure.started' and json_extract(payload, '$.kind') = 'record'`,
    tx,
    z.object({ target_id: z.string() }),
  );

  const open = pickOpenForget(
    forgets,
    new Set(erasureTargets.map((target) => Number(target.target_id))),
  );

  if (open !== undefined) {
    throw new Error(
      `record ${String(open.sequence)} begins a forget of a removed record that has not finished, so the migration stops. ${unfinishedRemedy}`,
    );
  }

  const sequences = new Set(removed);
  const keys = new Set(removedKeyIDs);

  const reaching = forgets.find(
    (entry) =>
      !entry.forget.startCallSequences.every((sequence) => sequences.has(sequence)) ||
      !entry.forget.cascadeKeyIDs.every((keyID) => keys.has(keyID)),
  );

  if (reaching !== undefined) {
    throw new Error(
      `record ${String(reaching.sequence)} forgets a removed record and reaches a record or key that the migration keeps, so the migration stops`,
    );
  }

  return forgets.map((entry) => entry.sequence);
}

// A begun forget finishes with a record.forgotten of its record, or hands its work to an erasure of
// that record, which the erasures' own check covers.
function pickOpenForget(
  forgets: readonly StoredForget[],
  erasureTargets: ReadonlySet<number>,
): StoredForget | undefined {
  const forgotten = new Set(
    forgets
      .filter((entry) => entry.kind === 'record.forgotten')
      .map((entry) => entry.forget.recordSequence),
  );

  return forgets.find(
    (entry) =>
      entry.kind === 'record.forget_started' &&
      !forgotten.has(entry.forget.recordSequence) &&
      !erasureTargets.has(entry.forget.recordSequence),
  );
}

// Only the fields that name what an erasure reaches. A field that names something no migration can
// tell is removed, such as a key family or a note, parses as absent and so reaches kept data.
const keySelectionSchema = z.object({ ids: z.array(z.string()).optional() });
const purgeSchema = z.object({ recordSequence: z.number(), itemIDs: z.array(z.string()) });
const callSequencesSchema = z.array(z.number()).default([]);

const sessionCauseSchema = z
  .object({
    recordSequence: z.number().optional(),
    callSequences: callSequencesSchema,
    sessions: z.string().optional(),
  })
  .default({ callSequences: [], sessions: 'none' });

const threadsSchema = z.union([z.array(z.string()), z.string()]);
const turnInputsSchema = z.object({ threads: threadsSchema }).default({ threads: 'none' });

const captureSchema = z.object({
  keys: keySelectionSchema,
  cleanupKeys: z.array(z.string()).default([]),
  sandboxCallIDs: z.array(z.string()).default([]),
  purges: z.array(purgeSchema).default([]),
  sessionCause: sessionCauseSchema,
  turnInputs: turnInputsSchema,
  placeID: z.string().optional(),
});

const erasureStartSchema = z.object({
  erasureID: z.string(),
  kind: z.string(),
  targetID: z.string(),
  parentID: z.string().nullable(),
  capture: captureSchema,
});

// The erasures that name only removed records: a record forget of one, an expiry whose every key
// is a removed record's, and each erasure either started. Both records of each go. When one of them
// has not finished, or reaches a kept record or key, its work would be lost, so the migration stops.
async function readErasureRecords(
  tx: Transaction<unknown>,
  removed: readonly number[],
  removedKeyIDs: readonly string[],
): Promise<number[]> {
  const rows = await readQueryRows(
    sql`select sequence, payload from records where kind = 'erasure.started'`,
    tx,
    payloadRowSchema,
  );

  const finishes = await readQueryRows(
    sql`select json_extract(payload, '$.erasureID') as erasure_id from records
      where kind = 'erasure.finished'`,
    tx,
    z.object({ erasure_id: z.string() }),
  );

  const starts = rows.map((row) => ({
    sequence: row.sequence,
    start: erasureStartSchema.parse(JSON.parse(row.payload)),
  }));

  const sequences = new Set(removed);
  const keys = new Set(removedKeyIDs);
  const finished = new Set(finishes.map((finish) => finish.erasure_id));

  const erasureIDs = collectRemovedErasureIDs(starts, sequences, keys);

  const open = starts.find(
    (entry) => erasureIDs.has(entry.start.erasureID) && !finished.has(entry.start.erasureID),
  );

  if (open !== undefined) {
    throw new Error(
      `erasure record ${String(open.sequence)} has not finished, so the migration stops. ${unfinishedRemedy}`,
    );
  }

  const reaching = starts.find(
    (entry) =>
      erasureIDs.has(entry.start.erasureID) && !isErasureContained(entry.start, sequences, keys),
  );

  if (reaching !== undefined) {
    throw new Error(
      `erasure record ${String(reaching.sequence)} reaches a record or key that the migration keeps, so the migration stops`,
    );
  }

  const found: number[] = [];

  for (const chunk of toChunks([...erasureIDs])) {
    const erasureRows = await readQueryRows(
      sql`select sequence from records
        where kind in ('erasure.started', 'erasure.finished')
          and json_extract(payload, '$.erasureID') in (${sql.join(chunk)})`,
      tx,
      sequenceSchema,
    );

    found.push(...erasureRows.map((row) => row.sequence));
  }

  return found;
}

type ErasureStart = z.output<typeof erasureStartSchema>;

interface StoredErasureStart {
  readonly sequence: number;
  readonly start: ErasureStart;
}

function collectRemovedErasureIDs(
  starts: readonly StoredErasureStart[],
  removed: ReadonlySet<number>,
  removedKeyIDs: ReadonlySet<string>,
): Set<string> {
  const roots = starts.filter((entry) =>
    entry.start.kind === 'expiry'
      ? isEveryKeyRemoved(entry.start.capture.keys.ids, removedKeyIDs)
      : entry.start.kind === 'record' && removed.has(Number(entry.start.targetID)),
  );

  const erasureIDs = new Set(roots.map((entry) => entry.start.erasureID));

  for (let size = -1; size !== erasureIDs.size;) {
    size = erasureIDs.size;

    for (const entry of starts) {
      if (entry.start.parentID !== null && erasureIDs.has(entry.start.parentID)) {
        erasureIDs.add(entry.start.erasureID);
      }
    }
  }

  return erasureIDs;
}

function isEveryKeyRemoved(
  keyIDs: readonly string[] | undefined,
  removed: ReadonlySet<string>,
): boolean {
  return keyIDs !== undefined && keyIDs.length > 0 && keyIDs.every((id) => removed.has(id));
}

// An expiry's target is the position its scan reached, which names no record.
function isErasureContained(
  start: ErasureStart,
  removed: ReadonlySet<number>,
  removedKeyIDs: ReadonlySet<string>,
): boolean {
  const capture = start.capture;
  const isRemoved = (sequence: number | string) => removed.has(Number(sequence));
  const isKeyRemoved = (keyID: string) => removedKeyIDs.has(keyID);
  const cause = capture.sessionCause;
  const threads = capture.turnInputs.threads;

  return (
    (start.kind === 'expiry' || (start.kind === 'record' && isRemoved(start.targetID))) &&
    capture.keys.ids !== undefined &&
    capture.keys.ids.every(isKeyRemoved) &&
    capture.cleanupKeys.every(isKeyRemoved) &&
    capture.sandboxCallIDs.every(isRemoved) &&
    capture.purges.every(
      (purge) => isRemoved(purge.recordSequence) && purge.itemIDs.length === 0,
    ) &&
    (cause.sessions === 'none' ||
      (cause.recordSequence !== undefined &&
        isRemoved(cause.recordSequence) &&
        cause.callSequences.every(isRemoved))) &&
    (threads === 'none' || (Array.isArray(threads) && threads.length === 0)) &&
    capture.placeID === undefined
  );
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
