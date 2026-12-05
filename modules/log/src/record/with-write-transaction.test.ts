import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDatabase } from '@heynixie/db/database';
import { sql } from 'kysely';
import { claimWriterEpoch } from './claim-writer-epoch';
import { queueCommitHook } from './queue-commit-hook';
import { subscribeToCommits } from './subscribe-to-commits';
import { withWriteTransaction } from './with-write-transaction';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-write-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const db = startDatabase(join(dataDir, 'nixie.db'));

  stack.defer(() => db.destroy());

  const other = startDatabase(join(dataDir, 'nixie.db'));

  stack.defer(() => other.destroy());

  await sql`create table notes (id text primary key)`.execute(db);

  return { db, other, commits: new EventTarget() };
}

test('it commits a write under the current writer epoch', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  await withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, async (tx) => {
    await sql`insert into notes (id) values ('n1')`.execute(tx);
  });

  const notes = await sql`select id from notes`.execute(ctx.db);

  expect(notes.rows).toStrictEqual([{ id: 'n1' }]);
});

test('it fires a commit event once the write has committed', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  const reads: Promise<{ readonly rows: readonly unknown[] }>[] = [];

  ctx.commits.addEventListener('commit', () => {
    reads.push(sql`select id from notes`.execute(ctx.other));
  });

  await withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, async (tx) => {
    await sql`insert into notes (id) values ('n1')`.execute(tx);
  });

  const notes = await Promise.all(reads);

  expect(notes.map((read) => read.rows)).toStrictEqual([[{ id: 'n1' }]]);
});

test('it fails a write transaction under an older epoch and commits none of it', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  await claimWriterEpoch(ctx.other);

  const write = withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, async (tx) => {
    await sql`insert into notes (id) values ('stale')`.execute(tx);
  });

  await write.catch(() => {});

  const notes = await sql`select id from notes`.execute(ctx.db);

  expect(write).rejects.toThrowWithMessage(
    Error,
    'writer epoch 1 is stale: the database holds writer epoch 2',
  );

  expect(notes.rows).toStrictEqual([]);
});

test('it fires no commit event for a write transaction that fails', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  const onCommit = mock<() => void>();

  ctx.commits.addEventListener('commit', onCommit);

  const write = withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, () =>
    Promise.reject(new Error('the write failed')),
  );

  await write.catch(() => {});

  expect(onCommit).not.toHaveBeenCalled();
});

test('it runs a queued commit hook once the write has committed', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  const ran: string[] = [];

  await withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, (tx) => {
    queueCommitHook(tx, () => {
      ran.push('hook');
    });

    return Promise.resolve();
  });

  expect(ran).toStrictEqual(['hook']);
});

test('it drops a queued commit hook when the write rolls back', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  const ran: string[] = [];

  const write = withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, (tx) => {
    queueCommitHook(tx, () => {
      ran.push('hook');
    });

    return Promise.reject(new Error('the handler failed'));
  });

  await write.catch(() => {});

  expect(ran).toStrictEqual([]);
});

test.each([
  ['insert into notes (id) values (1)', ['notes']],
  ['insert or replace into "notes" (id) values (1)', ['notes']],
  ['insert into MAIN."Notes" (id) values (1)', ['notes']],
  ['insert into main . notes (id) values (1)', null],
  ['update notes set id = 2', ['notes']],
  ['delete from notes', ['notes']],
  ['select id from notes', []],
  ['create table more_notes (id text)', null],
])('it tells the commit subscribers that %p wrote %p', async (statement, tables) => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  const written: (ReadonlySet<string> | null)[] = [];

  subscribeToCommits(
    ctx,
    () => {},
    (commit) => {
      written.push(commit.tables);

      return true;
    },
  );

  await withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, async (tx) => {
    await sql.raw(statement).execute(tx);
  });

  expect(written).toStrictEqual([tables === null ? null : new Set(tables)]);
});

test('it tells the commit subscribers each table that a query builder writes', async () => {
  const ctx = await setupTest();
  const epoch = await claimWriterEpoch(ctx.db);

  const written: (ReadonlySet<string> | null)[] = [];

  subscribeToCommits(
    ctx,
    () => {},
    (commit) => {
      written.push(commit.tables);

      return true;
    },
  );

  await withWriteTransaction({ db: ctx.db, epoch, commits: ctx.commits }, async (tx) => {
    const db = tx.$extendTables<{ notes: { id: string } }>();

    await db.insertInto('notes').values({ id: 'n1' }).execute();
    await db.updateTable('notes as note').set({ id: 'n2' }).execute();
  });

  expect(written).toStrictEqual([new Set(['notes'])]);
});
