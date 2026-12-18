import { expect, test } from 'bun:test';
import { createTestStore } from './create-test-store.ts';
import { demoOwner } from './demo-owner.ts';

test('#createTestStore reads back a committed value in its bytes', async () => {
  const ctx = await setupTest();

  await ctx.writeItem('item-1', ctx.marker);

  expect(ctx.countMarker()).toBe(1);
});

// secure_delete clears the value as it is deleted. An in-memory copy has no write-ahead log, so the
// adapter's tests prove scrub on a file.
test('#createTestStore leaves no trace of a deleted value in its bytes', async () => {
  const ctx = await setupTest();

  await ctx.writeItem('item-1', ctx.marker);

  await ctx.store.withWriteTransaction(async (tx) => {
    await demoOwner.toTables(tx).deleteFrom('demo_items').where('id', '=', 'item-1').execute();
  });

  expect(ctx.countMarker()).toBe(0);
});

test('#createTestStore gives each test its own database', async () => {
  const ctx = await setupTest();
  const other = await createTestStore([demoOwner]);

  await ctx.writeItem('item-1', null);

  const rows = await other.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').selectAll().execute(),
  );

  expect(rows).toStrictEqual([]);
});

async function setupTest() {
  const store = await createTestStore([demoOwner]);

  const marker = 'marker-5f3a9c1e-left-in-the-file';

  return {
    store,
    marker,
    writeItem: (id: string, label: string | null) =>
      store.withWriteTransaction(async (tx) => {
        await demoOwner.toTables(tx).insertInto('demo_items').values({ id, label }).execute();
      }),
    countMarker: () => new TextDecoder('latin1').decode(store.readBytes()).split(marker).length - 1,
  };
}

test('#createTestStore records the statements run since the newest recording started', async () => {
  const ctx = await setupTest();

  await ctx.writeItem('item-1', null);

  const first = ctx.store.recordStatements();

  await ctx.writeItem('item-2', 'spade');

  const second = ctx.store.recordStatements();

  await ctx.writeItem('item-3', 'rake');

  const inserts = [first, second].map((statements) =>
    statements
      .filter((statement) => statement.sql.startsWith('insert'))
      .map((statement) => statement.parameters),
  );

  expect(inserts).toStrictEqual([[['item-2', 'spade']], [['item-3', 'rake']]]);
});

test('#createTestStore returns the result of a write whose hook threw, and runs the later hooks', async () => {
  const errors: unknown[] = [];
  const ran: string[] = [];

  const store = await createTestStore([demoOwner], {
    onCommitHookError: (error) => {
      errors.push(error);
    },
  });

  const result = await store.withWriteTransaction((tx) => {
    tx.queueCommitHook(() => {
      throw new Error('hook failed');
    });

    tx.queueCommitHook(() => {
      ran.push('later');
    });

    return Promise.resolve('written');
  });

  expect({ result, ran, errors: errors.length }).toStrictEqual({
    result: 'written',
    ran: ['later'],
    errors: 1,
  });
});
