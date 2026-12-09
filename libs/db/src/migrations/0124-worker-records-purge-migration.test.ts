import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { workerRecordsPurgeMigration } from './0124-worker-records-purge-migration';

interface RecordOptions {
  readonly thread?: string;
  readonly parent?: number;
  readonly keyID?: string;
  readonly recordedAtMs?: number;
}

interface TaskRunOptions {
  readonly runID: string;
  readonly openedSequence: number;
  readonly opened: object;
  readonly endedSequence?: number;
  readonly ended?: object;
}

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: workerRecordsPurgeMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  const writeRecord = async (
    kind: string,
    payload: object,
    options: RecordOptions = {},
  ): Promise<number> => {
    const rows = await readQueryRows(
      sql`insert into records
          (recorded_at, kind, thread, parent, snapshot_hash, payload, key_id, sealed)
        values (${options.recordedAtMs ?? 1}, ${kind}, ${options.thread ?? 'task-1'},
          ${options.parent ?? null}, 'snapshot', ${JSON.stringify(payload)},
          ${options.keyID ?? null}, ${options.keyID === undefined ? null : new Uint8Array([1])})
        returning sequence`,
      db,
      z.object({ sequence: z.number() }),
    );

    return rows[0]?.sequence ?? 0;
  };

  const readRows = (query: ReturnType<typeof sql>) =>
    readQueryRows(query, db, z.record(z.string(), z.unknown()));

  return {
    db,
    runMigration: () => db.transaction().execute((tx) => workerRecordsPurgeMigration.up(tx)),
    writeRecord,
    writeLedgerRow: async (ledgerKey: string, amount: number): Promise<void> => {
      const [counter = '', unit = '', kind = '', start = ''] = ledgerKey.split('|');

      await sql`insert into spend_ledger
          (ledger_key, counter, unit, period_kind, period_start, amount)
        values (${ledgerKey}, ${counter}, ${unit}, ${kind}, ${start}, ${amount})`.execute(db);
    },
    writeBucket: async (bucketStartMs: number, turns: number): Promise<void> => {
      await sql`insert into spend_turns (bucket_start, turns)
        values (${bucketStartMs}, ${turns})`.execute(db);
    },
    writeFolded: async (throughSequence: number): Promise<void> => {
      await sql`insert into spend_turns_folded (id, through_sequence)
        values (1, ${throughSequence})`.execute(db);
    },
    writeChange: async (
      sequence: number,
      projection: string,
      rowKey: string,
      row: object,
    ): Promise<void> => {
      await sql`insert into projection_changes (sequence, projection, row_key, row)
        values (${sequence}, ${projection}, ${rowKey}, ${JSON.stringify(row)})`.execute(db);
    },
    writeTaskRun: async (run: TaskRunOptions): Promise<void> => {
      await sql`insert into task_runs
          (run_id, task_id, opened_sequence, started_at, opened, ended_sequence, ended_at, ended)
        values (${run.runID}, 'task-1', ${run.openedSequence}, 1, ${JSON.stringify(run.opened)},
          ${run.endedSequence ?? null}, ${run.endedSequence === undefined ? null : 1},
          ${run.ended === undefined ? null : JSON.stringify(run.ended)})`.execute(db);
    },
    readPayloads: (kind: string) =>
      readRows(sql`select sequence, payload from records where kind = ${kind} order by sequence`),
    readTaskRuns: () =>
      readRows(sql`select run_id, opened_sequence, opened, ended_sequence, ended from task_runs
        order by run_id`),
    writeExpiredKey: async (keyID: string, startedSequence: number): Promise<void> => {
      await sql`insert into expired_keys (key_id, started_sequence)
        values (${keyID}, ${startedSequence})`.execute(db);
    },
    readKinds: async (): Promise<string[]> => {
      const rows = await readQueryRows(
        sql`select kind from records order by sequence`,
        db,
        z.object({ kind: z.string() }),
      );

      return rows.map((row) => row.kind);
    },
    readPurgedKeys: async (): Promise<string[]> => {
      const rows = await readQueryRows(
        sql`select key_id from purged_record_keys order by key_id`,
        db,
        z.object({ key_id: z.string() }),
      );

      return rows.map((row) => row.key_id);
    },
    readExpiredKeys: () => readRows(sql`select key_id from expired_keys order by key_id`),
    readLedger: () =>
      readRows(sql`select ledger_key, amount from spend_ledger order by ledger_key`),
    readBuckets: () =>
      readRows(sql`select bucket_start, turns from spend_turns order by bucket_start`),
    readChanges: (projection: string) =>
      readRows(sql`select sequence, row_key, row from projection_changes
        where projection = ${projection} order by sequence, row_key`),
  };
}

test('it moves the schema to version 124', () => {
  expect(nixieSchema.migrations.indexOf(workerRecordsPurgeMigration) + 1).toBe(124);
});

test("it removes each worker run's records and the forgets that name them, and keeps every other record", async () => {
  const ctx = await setupTest();
  const call = await ctx.writeRecord('tool_called', { tool: 'worker.run' });

  await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'box-1',
    reason: 'run_start',
    countMicros: 0,
  });

  await ctx.writeRecord('worker.run_started', { workerRunID: 'worker-run-1' }, { parent: call });

  const turn = await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1', dollars: 0.2 },
    {
      parent: call,
      keyID: 'key-turn',
    },
  );

  await ctx.writeRecord(
    'worker.gateway_charged',
    { workerRunID: 'worker-run-1', dollars: 0.1 },
    {
      parent: call,
    },
  );

  const ended = await ctx.writeRecord(
    'worker.run_ended',
    { workerRunID: 'worker-run-1' },
    {
      parent: call,
      keyID: 'key-ended',
    },
  );

  await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'box-2',
    reason: 'worker_end',
    countMicros: 300_000,
  });

  await ctx.writeRecord('tool_result', { callID: 'call-1' }, { parent: call, keyID: 'key-result' });

  await ctx.writeRecord(
    'record.forget_started',
    { recordSequence: turn },
    { thread: 'conversation' },
  );

  await ctx.writeRecord('record.forgotten', { recordSequence: turn }, { thread: 'conversation' });

  await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-record',
    kind: 'record',
    targetID: String(ended),
    parentID: null,
    capture: { keys: { ids: ['key-ended'] }, sessionCause: { recordSequence: ended } },
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-record',
    kind: 'record',
    targetID: String(ended),
  });

  await ctx.runMigration();

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual([
    'tool_called',
    'task.meter_read',
    'task.meter_read',
    'tool_result',
    'record.purged',
  ]);
});

test("it lists each removed record's key, and removes only the expired keys that a removed record held", async () => {
  const ctx = await setupTest();
  const call = await ctx.writeRecord('tool_called', { tool: 'worker.run' });

  await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    {
      parent: call,
      keyID: 'key-turn',
    },
  );

  await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    {
      parent: call,
      keyID: 'key-late',
    },
  );

  await ctx.writeRecord(
    'worker.run_ended',
    { workerRunID: 'worker-run-1' },
    {
      parent: call,
      keyID: 'key-ended',
    },
  );

  await ctx.writeRecord('tool_result', {}, { parent: call, keyID: 'key-result' });

  const workerExpiry = await ctx.writeRecord('erasure.started', {
    erasureID: 'expiry-worker',
    kind: 'expiry',
    targetID: '4',
    parentID: null,
    capture: { keys: { ids: ['key-late'] } },
  });

  const mixedExpiry = await ctx.writeRecord('erasure.started', {
    erasureID: 'expiry-mixed',
    kind: 'expiry',
    targetID: '5',
    parentID: null,
    capture: { keys: { ids: ['key-turn', 'key-result'] } },
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'expiry-worker',
    kind: 'expiry',
    targetID: '4',
  });

  await ctx.writeExpiredKey('key-late', workerExpiry);
  await ctx.writeExpiredKey('key-turn', mixedExpiry);
  await ctx.writeExpiredKey('key-result', mixedExpiry);
  await ctx.runMigration();

  expect({
    purged: await ctx.readPurgedKeys(),
    expired: await ctx.readExpiredKeys(),
    kinds: await ctx.readKinds(),
  }).toStrictEqual({
    purged: ['key-ended', 'key-late', 'key-turn'],
    expired: [{ key_id: 'key-result' }],
    kinds: ['tool_called', 'tool_result', 'erasure.started', 'record.purged'],
  });
});

test("it drops each worker run's ledger rows and the changes of its removed records, and keeps each task run's row", async () => {
  const ctx = await setupTest();

  const start = await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'box-1',
    reason: 'run_start',
    countMicros: 1000,
  });

  await ctx.writeRecord('worker.turn_ended', { workerRunID: 'worker-run-1', taskRunID: 'run-1' });

  const workerRead = await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'box-2',
    reason: 'worker_end',
    countMicros: 300_000,
  });

  const ended = await ctx.writeRecord('worker.run_ended', {
    workerRunID: 'worker-run-1',
    taskRunID: 'run-1',
  });

  const stepEnd = await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'box-1',
    reason: 'step_end',
    countMicros: 4000,
  });

  const runKey = 'task_run:run-1|micros:USD|none|';
  const workerKey = 'worker_run:worker-run-1|micros:USD|none|';
  const otherKey = 'task_run:run-2|micros:USD|none|';

  await ctx.writeLedgerRow(runKey, 803_000);
  await ctx.writeLedgerRow(workerKey, 500_000);
  await ctx.writeLedgerRow(otherKey, 7000);
  await ctx.writeChange(start, 'spend_ledger', runKey, { ledger_key: runKey, amount: 0 });

  await ctx.writeChange(workerRead, 'spend_ledger', runKey, {
    ledger_key: runKey,
    amount: 800_000,
  });

  await ctx.writeChange(ended, 'spend_ledger', workerKey, {
    ledger_key: workerKey,
    amount: 500_000,
  });

  await ctx.writeChange(stepEnd, 'spend_ledger', runKey, { ledger_key: runKey, amount: 803_000 });
  await ctx.runMigration();

  expect({
    ledger: await ctx.readLedger(),
    changes: await ctx.readChanges('spend_ledger'),
  }).toStrictEqual({
    ledger: [
      { ledger_key: runKey, amount: 803_000 },
      { ledger_key: otherKey, amount: 7000 },
    ],
    changes: [
      { sequence: start, row_key: runKey, row: JSON.stringify({ ledger_key: runKey, amount: 0 }) },
      {
        sequence: workerRead,
        row_key: runKey,
        row: JSON.stringify({ ledger_key: runKey, amount: 800_000 }),
      },
      {
        sequence: stepEnd,
        row_key: runKey,
        row: JSON.stringify({ ledger_key: runKey, amount: 803_000 }),
      },
    ],
  });
});

test.each([
  ['worker_start', 'step_start'],
  ['worker_end', 'step_end'],
])(
  'it keeps a read with the reason %s as an ordinary read with the reason %s',
  async (workerReason, keptReason) => {
    const ctx = await setupTest();

    const start = await ctx.writeRecord('task.meter_read', {
      taskRunID: 'run-1',
      sandbox: 'task-1',
      reason: 'run_start',
      countMicros: 0,
    });

    const workerRead = await ctx.writeRecord(
      'task.meter_read',
      { taskRunID: 'run-1', sandbox: 'task-1', reason: workerReason, countMicros: 300_000 },
      { keyID: 'key-read' },
    );

    await ctx.runMigration();

    expect({
      reads: await ctx.readPayloads('task.meter_read'),
      purged: await ctx.readPurgedKeys(),
    }).toStrictEqual({
      reads: [
        {
          sequence: start,
          payload: JSON.stringify({
            taskRunID: 'run-1',
            sandbox: 'task-1',
            reason: 'run_start',
            countMicros: 0,
          }),
        },
        {
          sequence: workerRead,
          payload: JSON.stringify({
            taskRunID: 'run-1',
            sandbox: 'task-1',
            reason: keptReason,
            countMicros: 300_000,
          }),
        },
      ],
      purged: [],
    });
  },
);

test('it leaves the ledger row, the saved end, the counts of the meter reads and the task run row of a task run that had a worker run as they were', async () => {
  const ctx = await setupTest();

  const metered = await ctx.writeRecord('task.run_opened', {
    runID: 'run-1',
    taskID: 'task-1',
    meter: 'records',
  });

  const unmetered = await ctx.writeRecord('task.run_opened', { runID: 'run-2', taskID: 'task-1' });

  const start = await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'task-1',
    reason: 'run_start',
    countMicros: 0,
  });

  await ctx.writeRecord('worker.turn_ended', {
    workerRunID: 'worker-run-1',
    taskRunID: 'run-1',
    dollars: 0.3,
  });

  const workerRead = await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'task-1',
    reason: 'worker_end',
    countMicros: 300_000,
  });

  const stepEnd = await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'task-1',
    reason: 'step_end',
    countMicros: 350_000,
  });

  await ctx.writeRecord('worker.gateway_charged', {
    workerRunID: 'worker-run-2',
    taskRunID: 'run-2',
    dollars: 0.1,
  });

  const meteredEnd = await ctx.writeRecord('task.run_ended', {
    runID: 'run-1',
    used: { turns: 2, dollars: 0.35 },
  });

  const unmeteredEnd = await ctx.writeRecord('task.run_ended', {
    runID: 'run-2',
    used: { turns: 1, dollars: 0.15 },
  });

  await ctx.writeTaskRun({
    runID: 'run-1',
    openedSequence: metered,
    opened: { runID: 'run-1', taskID: 'task-1', meter: 'records' },
    endedSequence: meteredEnd,
    ended: { runID: 'run-1', used: { turns: 2, dollars: 0.35 } },
  });

  await ctx.writeTaskRun({
    runID: 'run-2',
    openedSequence: unmetered,
    opened: { runID: 'run-2', taskID: 'task-1' },
    endedSequence: unmeteredEnd,
    ended: { runID: 'run-2', used: { turns: 1, dollars: 0.15 } },
  });

  const meteredKey = 'task_run:run-1|micros:USD|none|';
  const unmeteredKey = 'task_run:run-2|micros:USD|none|';

  await ctx.writeLedgerRow(meteredKey, 350_000);
  await ctx.writeLedgerRow(unmeteredKey, 150_000);

  await ctx.writeChange(stepEnd, 'spend_ledger', meteredKey, {
    ledger_key: meteredKey,
    amount: 350_000,
  });

  await ctx.writeChange(unmeteredEnd, 'spend_ledger', unmeteredKey, {
    ledger_key: unmeteredKey,
    amount: 150_000,
  });

  await ctx.writeChange(unmeteredEnd, 'task_runs', 'run-2', {
    run_id: 'run-2',
    ended: JSON.stringify({ runID: 'run-2', used: { turns: 1, dollars: 0.15 } }),
  });

  await ctx.runMigration();

  expect({
    ledger: await ctx.readLedger(),
    ledgerChanges: await ctx.readChanges('spend_ledger'),
    ends: await ctx.readPayloads('task.run_ended'),
    reads: await ctx.readPayloads('task.meter_read'),
    taskRuns: await ctx.readTaskRuns(),
    taskRunChanges: await ctx.readChanges('task_runs'),
  }).toStrictEqual({
    ledger: [
      { ledger_key: meteredKey, amount: 350_000 },
      { ledger_key: unmeteredKey, amount: 150_000 },
    ],
    ledgerChanges: [
      {
        sequence: stepEnd,
        row_key: meteredKey,
        row: JSON.stringify({ ledger_key: meteredKey, amount: 350_000 }),
      },
      {
        sequence: unmeteredEnd,
        row_key: unmeteredKey,
        row: JSON.stringify({ ledger_key: unmeteredKey, amount: 150_000 }),
      },
    ],
    ends: [
      {
        sequence: meteredEnd,
        payload: JSON.stringify({ runID: 'run-1', used: { turns: 2, dollars: 0.35 } }),
      },
      {
        sequence: unmeteredEnd,
        payload: JSON.stringify({ runID: 'run-2', used: { turns: 1, dollars: 0.15 } }),
      },
    ],
    reads: [
      {
        sequence: start,
        payload: JSON.stringify({
          taskRunID: 'run-1',
          sandbox: 'task-1',
          reason: 'run_start',
          countMicros: 0,
        }),
      },
      {
        sequence: workerRead,
        payload: JSON.stringify({
          taskRunID: 'run-1',
          sandbox: 'task-1',
          reason: 'step_end',
          countMicros: 300_000,
        }),
      },
      {
        sequence: stepEnd,
        payload: JSON.stringify({
          taskRunID: 'run-1',
          sandbox: 'task-1',
          reason: 'step_end',
          countMicros: 350_000,
        }),
      },
    ],
    taskRuns: [
      {
        run_id: 'run-1',
        opened_sequence: metered,
        opened: JSON.stringify({ runID: 'run-1', taskID: 'task-1', meter: 'records' }),
        ended_sequence: meteredEnd,
        ended: JSON.stringify({ runID: 'run-1', used: { turns: 2, dollars: 0.35 } }),
      },
      {
        run_id: 'run-2',
        opened_sequence: unmetered,
        opened: JSON.stringify({ runID: 'run-2', taskID: 'task-1' }),
        ended_sequence: unmeteredEnd,
        ended: JSON.stringify({ runID: 'run-2', used: { turns: 1, dollars: 0.15 } }),
      },
    ],
    taskRunChanges: [
      {
        sequence: unmeteredEnd,
        row_key: 'run-2',
        row: JSON.stringify({
          run_id: 'run-2',
          ended: JSON.stringify({ runID: 'run-2', used: { turns: 1, dollars: 0.15 } }),
        }),
      },
    ],
  });
});

test('it keeps the sequence of a removed newest record taken, so the next record gets a new one', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('owner_message', {});
  await ctx.writeRecord('worker.run_started', { workerRunID: 'worker-run-1' });

  const newest = await ctx.writeRecord('worker.run_ended', { workerRunID: 'worker-run-1' });

  await ctx.runMigration();

  const next = await ctx.writeRecord('owner_message', {});

  expect(next).toBe(newest + 1);
});

test("it takes each counted worker turn out of its bucket and out of the bucket's later changes", async () => {
  const ctx = await setupTest();

  const bucketMs = 900_000;

  await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    {
      recordedAtMs: bucketMs * 10 + 5,
    },
  );

  const kept = await ctx.writeRecord('model.turn_ended', {}, { recordedAtMs: bucketMs * 10 + 60 });

  await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    {
      recordedAtMs: bucketMs * 11 + 5,
    },
  );

  const folded = await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    {
      recordedAtMs: bucketMs * 11 + 9,
    },
  );

  await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    {
      recordedAtMs: bucketMs * 12 + 5,
    },
  );

  await ctx.writeBucket(bucketMs * 10, 2);
  await ctx.writeBucket(bucketMs * 11, 2);
  await ctx.writeFolded(folded);

  await ctx.writeChange(kept, 'spend_turns', String(bucketMs * 10), {
    bucket_start: bucketMs * 10,
    turns: 2,
  });

  await ctx.runMigration();

  expect({
    buckets: await ctx.readBuckets(),
    changes: await ctx.readChanges('spend_turns'),
  }).toStrictEqual({
    buckets: [{ bucket_start: bucketMs * 10, turns: 1 }],
    changes: [
      {
        sequence: kept,
        row_key: String(bucketMs * 10),
        row: JSON.stringify({ bucket_start: bucketMs * 10, turns: 1 }),
      },
    ],
  });
});

test('it puts back the triggers that refuse a delete of a record', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeRecord('owner_message', {});

  await ctx.writeRecord('worker.run_started', { workerRunID: 'worker-run-1' });
  await ctx.runMigration();

  const [removed] = await Promise.allSettled([
    sql`delete from records where sequence = ${kept}`.execute(ctx.db),
  ]);

  expect(removed).toMatchObject({ status: 'rejected' });
});

test('it creates an empty key list and changes nothing else in a database with no worker run', async () => {
  const ctx = await setupTest();
  const turn = await ctx.writeRecord('model.turn_ended', {}, { recordedAtMs: 900_000 });

  await ctx.writeRecord('task.meter_read', {
    taskRunID: 'run-1',
    sandbox: 'box-1',
    reason: 'run_start',
    countMicros: 1000,
  });

  await ctx.writeLedgerRow('task_run:run-1|micros:USD|none|', 2000);
  await ctx.writeBucket(900_000, 1);
  await ctx.writeChange(turn, 'spend_turns', '900000', { bucket_start: 900_000, turns: 1 });
  await ctx.runMigration();

  expect({
    kinds: await ctx.readKinds(),
    purged: await ctx.readPurgedKeys(),
    ledger: await ctx.readLedger(),
    buckets: await ctx.readBuckets(),
    changes: await ctx.readChanges('spend_turns'),
  }).toStrictEqual({
    kinds: ['model.turn_ended', 'task.meter_read'],
    purged: [],
    ledger: [{ ledger_key: 'task_run:run-1|micros:USD|none|', amount: 2000 }],
    buckets: [{ bucket_start: 900_000, turns: 1 }],
    changes: [
      {
        sequence: turn,
        row_key: '900000',
        row: JSON.stringify({ bucket_start: 900_000, turns: 1 }),
      },
    ],
  });
});

test('it stops and names the kept record that points at a worker run record', async () => {
  const ctx = await setupTest();

  const started = await ctx.writeRecord(
    'worker.run_started',
    { workerRunID: 'worker-run-1' },
    {
      keyID: 'key-started',
    },
  );

  await ctx.writeRecord('moment.kept', { firstSequence: started, lastSequence: started });

  const [migrated] = await Promise.allSettled([ctx.runMigration()]);

  expect(migrated).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(/^record \d+ refers to a record/u) },
  });
});

test('it leaves every record in place when it stops', async () => {
  const ctx = await setupTest();
  const started = await ctx.writeRecord('worker.run_started', { workerRunID: 'worker-run-1' });

  await ctx.writeRecord('moment.kept', { firstSequence: started, lastSequence: started });
  await Promise.allSettled([ctx.runMigration()]);

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual(['worker.run_started', 'moment.kept']);
});

test("it stops and names a pending erasure started by a worker record's forget that targets a kept record", async () => {
  const ctx = await setupTest();

  const message = await ctx.writeRecord(
    'owner_message',
    { text: 'kept' },
    { keyID: 'key-message' },
  );

  const turn = await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    { keyID: 'key-turn' },
  );

  await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-root',
    kind: 'record',
    targetID: String(turn),
    parentID: null,
    capture: { keys: { ids: ['key-turn'] }, sessionCause: { recordSequence: turn } },
  });

  const child = await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-child',
    kind: 'record',
    targetID: String(message),
    parentID: 'erasure-root',
    capture: { keys: { ids: ['key-message'] }, sessionCause: { recordSequence: message } },
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-root',
    kind: 'record',
    targetID: String(turn),
  });

  const [migrated] = await Promise.allSettled([ctx.runMigration()]);

  const named = new RegExp(`^erasure record ${String(child)} has not finished`, 'u');

  const kinds = await ctx.readKinds();

  expect(migrated).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(named) },
  });

  expect(kinds).toStrictEqual([
    'owner_message',
    'worker.turn_ended',
    'erasure.started',
    'erasure.started',
    'erasure.finished',
  ]);
});

test("it stops and names a finished erasure started by a worker record's forget that targets a kept record", async () => {
  const ctx = await setupTest();
  const message = await ctx.writeRecord('owner_message', { text: 'kept' });
  const turn = await ctx.writeRecord('worker.turn_ended', { workerRunID: 'worker-run-1' });

  await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-root',
    kind: 'record',
    targetID: String(turn),
    parentID: null,
    capture: { keys: { ids: [] }, sessionCause: { recordSequence: turn } },
  });

  const child = await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-child',
    kind: 'record',
    targetID: String(message),
    parentID: 'erasure-root',
    capture: { keys: { ids: [] }, sessionCause: { recordSequence: message } },
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-child',
    kind: 'record',
    targetID: String(message),
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-root',
    kind: 'record',
    targetID: String(turn),
  });

  const [migrated] = await Promise.allSettled([ctx.runMigration()]);

  const named = new RegExp(`^erasure record ${String(child)} reaches a record`, 'u');

  expect(migrated).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(named) },
  });
});

test('it stops on an unfinished erasure of a worker record that still owes a turn input cleanup, and changes nothing', async () => {
  const ctx = await setupTest();
  const turn = await ctx.writeRecord('worker.turn_ended', { workerRunID: 'worker-run-1' });

  const started = await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-turn',
    kind: 'record',
    targetID: String(turn),
    parentID: null,
    capture: {
      keys: { ids: [] },
      sessionCause: { recordSequence: turn },
      turnInputs: { threads: [], cleaned: false, floor: turn },
    },
  });

  const [migrated] = await Promise.allSettled([ctx.runMigration()]);

  const named = new RegExp(
    `^erasure record ${String(started)} has not finished.*Start the previous release once`,
    'u',
  );

  const kinds = await ctx.readKinds();

  expect(migrated).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(named) },
  });

  expect(kinds).toStrictEqual(['worker.turn_ended', 'erasure.started']);
});

test('it removes a finished erasure of a worker record whose turn input cleanup named no thread', async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('owner_message', { text: 'kept' });

  const turn = await ctx.writeRecord('worker.turn_ended', { workerRunID: 'worker-run-1' });

  await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-turn',
    kind: 'record',
    targetID: String(turn),
    parentID: null,
    capture: {
      keys: { ids: [] },
      sessionCause: { recordSequence: turn },
      turnInputs: { threads: [], cleaned: false, floor: turn },
    },
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-turn',
    kind: 'record',
    targetID: String(turn),
  });

  await ctx.writeRecord('owner_message', { text: 'newest' });
  await ctx.runMigration();

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual(['owner_message', 'owner_message']);
});

test('it stops on a begun forget of a worker record that has not finished', async () => {
  const ctx = await setupTest();
  const turn = await ctx.writeRecord('worker.turn_ended', { workerRunID: 'worker-run-1' });
  const forget = await ctx.writeRecord('record.forget_started', { recordSequence: turn });
  const [migrated] = await Promise.allSettled([ctx.runMigration()]);

  const named = new RegExp(`^record ${String(forget)} begins a forget`, 'u');

  expect(migrated).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(named) },
  });
});

test("it removes an erasure started by a worker record's forget that reaches only removed records", async () => {
  const ctx = await setupTest();

  await ctx.writeRecord('owner_message', { text: 'kept' });

  const turn = await ctx.writeRecord(
    'worker.turn_ended',
    { workerRunID: 'worker-run-1' },
    { keyID: 'key-turn' },
  );

  const ended = await ctx.writeRecord(
    'worker.run_ended',
    { workerRunID: 'worker-run-1' },
    { keyID: 'key-ended' },
  );

  await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-root',
    kind: 'record',
    targetID: String(turn),
    parentID: null,
    capture: { keys: { ids: ['key-turn'] }, sessionCause: { recordSequence: turn } },
  });

  await ctx.writeRecord('erasure.started', {
    erasureID: 'erasure-child',
    kind: 'record',
    targetID: String(ended),
    parentID: 'erasure-root',
    capture: { keys: { ids: ['key-ended'] }, sessionCause: { recordSequence: ended } },
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-child',
    kind: 'record',
    targetID: String(ended),
  });

  await ctx.writeRecord('erasure.finished', {
    erasureID: 'erasure-root',
    kind: 'record',
    targetID: String(turn),
  });

  await ctx.writeRecord('owner_message', { text: 'newest' });
  await ctx.runMigration();

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual(['owner_message', 'owner_message']);
});

test("it stops and names a worker record's forget that reaches a kept start call", async () => {
  const ctx = await setupTest();
  const call = await ctx.writeRecord('tool_called', { tool: 'task.start' });
  const turn = await ctx.writeRecord('worker.turn_ended', { workerRunID: 'worker-run-1' });

  const forget = await ctx.writeRecord('record.forget_started', {
    recordSequence: turn,
    startCallSequences: [call],
  });

  await ctx.writeRecord('record.forgotten', { recordSequence: turn });

  const [migrated] = await Promise.allSettled([ctx.runMigration()]);

  const named = new RegExp(`^record ${String(forget)} forgets`, 'u');

  expect(migrated).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(named) },
  });
});
