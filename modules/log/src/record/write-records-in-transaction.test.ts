import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { readTestRecordKeyRows } from '../test-utils/read-test-record-key-rows';
import { startTestLog } from '../test-utils/start-test-log';
import { logProjections } from './log-projections';
import { registerRecordTopics } from './register-record-topics';
import { subscribeToChanged } from './subscribe-to-changed';
import { withWriteTransaction } from './with-write-transaction';
import { writeRecords } from './write-records';
import { writeRecordsInTransaction } from './write-records-in-transaction';

async function setupTest() {
  const testLog = await startTestLog();

  const changes: (readonly string[])[] = [];

  subscribeToChanged(testLog.writer, (topics) => {
    changes.push(topics);
  });

  return { ...testLog, changes };
}

test('it commits the records with the rows the caller writes in the same transaction', async () => {
  const ctx = await setupTest();

  await sql`create table notes (title text not null) strict`.execute(ctx.writer.db);

  const records = await withWriteTransaction(ctx.writer, async (tx) => {
    await sql`insert into notes (title) values ('seeded')`.execute(tx);

    return writeRecordsInTransaction(tx, ctx.log, [
      { kind: 'note_written', definitions: { snapshotHash: 'sha256:aa11' } },
    ]);
  });

  const notes = await sql`select title from notes`.execute(ctx.writer.db);
  const stored = await sql`select sequence, kind from records`.execute(ctx.writer.db);

  expect(records.map((record) => record.sequence)).toStrictEqual([1]);
  expect(notes.rows).toStrictEqual([{ title: 'seeded' }]);
  expect(stored.rows).toStrictEqual([{ sequence: 1, kind: 'note_written' }]);
});

test('it rolls the records back when the caller fails after writing them', async () => {
  const ctx = await setupTest();

  await sql`create table notes (title text not null) strict`.execute(ctx.writer.db);

  const write = withWriteTransaction(ctx.writer, async (tx) => {
    await writeRecordsInTransaction(tx, ctx.log, [
      { kind: 'note_written', definitions: { snapshotHash: 'sha256:aa11' } },
    ]);

    await sql`insert into notes (title) values (null)`.execute(tx);
  });

  await write.catch(() => {});

  const notes = await sql`select title from notes`.execute(ctx.writer.db);
  const stored = await sql`select sequence from records`.execute(ctx.writer.db);

  expect(write).rejects.toThrow('NOT NULL constraint failed');
  expect(notes.rows).toStrictEqual([]);
  expect(stored.rows).toStrictEqual([]);
});

test('it sends the topics of a record the caller commits after catching its failed fold', async () => {
  const ctx = await setupTest();

  registerRecordTopics(ctx.writer, { owner_message: ['tasks'] });

  const failing = {
    table: 'threads',
    keyColumn: 'thread',
    fold: () => Promise.reject(new Error('the fold failed')),
  };

  const log = { ...ctx.log, projections: [...logProjections, failing] };

  const committed = await withWriteTransaction(ctx.writer, async (tx) => {
    const write = writeRecordsInTransaction(tx, log, [
      {
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:aa11' },
        thread: 'conversation',
      },
    ]);

    await write.catch(() => {});

    return { write };
  });

  const stored = await sql`select kind from records`.execute(ctx.writer.db);

  expect(committed.write).rejects.toThrowWithMessage(Error, 'the fold failed');
  expect(stored.rows).toStrictEqual([{ kind: 'owner_message' }]);
  expect(ctx.changes).toStrictEqual([['tasks']]);
});

test('it refuses a decision with an unknown context before writing its record', async () => {
  const ctx = await setupTest();

  registerRecordTopics(ctx.writer, { owner_message: ['tasks'] });

  const committed = await withWriteTransaction(ctx.writer, async (tx) => {
    const write = writeRecordsInTransaction(tx, ctx.log, [
      {
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:aa11' },
        decision: {
          outcome: 'allow',
          stage: 1,
          rule: null,
          inputs: {
            toolList: [],
            context: 'no-such-context',
            definitionID: null,
            sources: [],
            turnMessageSequence: null,
            onBehalfOf: [],
          },
        },
      },
    ]);

    await write.catch(() => {});

    return { write };
  });

  const stored = await sql`select kind from records`.execute(ctx.writer.db);

  expect(committed.write).rejects.toThrow('no such decision context');
  expect(stored.rows).toStrictEqual([]);
  expect(ctx.changes).toStrictEqual([]);
});

test('it sends no topic for a record whose insert the caller catches and commits past', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    { kind: 'owner_message', definitions: { snapshotHash: 'sha256:aa11' }, stepKey: 'step-1' },
  ]);

  registerRecordTopics(ctx.writer, { 'model.reply': ['memory'] });

  const committed = await withWriteTransaction(ctx.writer, async (tx) => {
    const write = writeRecordsInTransaction(tx, ctx.log, [
      { kind: 'model.reply', definitions: { snapshotHash: 'sha256:aa11' }, stepKey: 'step-1' },
    ]);

    await write.catch(() => {});

    return { write };
  });

  const stored = await sql`select kind from records`.execute(ctx.writer.db);

  expect(committed.write).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_UNIQUE' });
  expect(stored.rows).toStrictEqual([{ kind: 'owner_message' }]);
  expect(ctx.changes).toStrictEqual([]);
});

test('it keeps the key of a record that rolls back under the key ID that the input names', async () => {
  const ctx = await setupTest();

  const write = withWriteTransaction(ctx.writer, async (tx) => {
    await writeRecordsInTransaction(tx, ctx.log, [
      {
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:aa11' },
        erasable: { text: 'a note about the garden' },
        keyID: '6f2c1d58-0a4e-4c1b-9d55-2b7c3a1e9f10',
      },
    ]);

    throw new Error('the caller failed');
  });

  await write.catch(() => {});

  const keys = await readTestRecordKeyRows(ctx.writer);

  expect(keys.map((key) => key.key_id)).toStrictEqual(['6f2c1d58-0a4e-4c1b-9d55-2b7c3a1e9f10']);
});
