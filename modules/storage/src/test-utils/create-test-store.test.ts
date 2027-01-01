import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createTestStore } from './create-test-store.ts';
import type { TestStore } from './create-test-store.ts';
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

test('#createTestStore opens a copy of the bytes of a file in write-ahead log mode', async () => {
  const ctx = await setupTest();

  await ctx.writeItem('item-1', 'spade');

  // the 2 in bytes 18 and 19 that SQLite writes for a write-ahead log
  const bytes = ctx.store.readBytes().fill(2, 18, 20);

  const copy = await createTestStore([demoOwner], { bytes });

  await copy.withWriteTransaction(async (tx) => {
    await demoOwner
      .toTables(tx)
      .insertInto('demo_items')
      .values({ id: 'item-2', label: null })
      .execute();
  });

  const copied = await ctx.readIDs(copy);
  const original = await ctx.readIDs(ctx.store);

  expect({ copied, original, mode: bytes.slice(18, 20) }).toStrictEqual({
    copied: [{ id: 'item-1' }, { id: 'item-2' }],
    original: [{ id: 'item-1' }],
    mode: new Uint8Array([2, 2]),
  });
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
    readIDs: (from: TestStore) =>
      from.withReadTransaction((tx) =>
        demoOwner.toTables(tx).selectFrom('demo_items').select('id').orderBy('id').execute(),
      ),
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

  const writes = [first, second].map((statements) =>
    statements.map((statement) => [statement.sql, statement.parameters]),
  );

  expect(writes).toStrictEqual([
    [
      ['begin', []],
      [expect.stringMatching(/^insert into /u), ['item-2', 'spade']],
      ['commit', []],
    ],
    [
      ['begin', []],
      [expect.stringMatching(/^insert into /u), ['item-3', 'rake']],
      ['commit', []],
    ],
  ]);
});

test('#createTestStore records a failed insert before its rollback', async () => {
  const ctx = await setupTest();

  await ctx.writeItem('item-1', 'trowel');

  const statements = ctx.store.recordStatements();

  await expect(ctx.writeItem('item-1', 'fork')).rejects.toThrow();

  expect(statements.map((statement) => [statement.sql, statement.parameters])).toStrictEqual([
    ['begin', []],
    [expect.stringMatching(/^insert into /u), ['item-1', 'fork']],
    ['rollback', []],
  ]);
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

test('#crash rolls back the write it cut, and the next store takes writes', async () => {
  const ctx = await setupTest();

  const next = Promise.withResolvers<TestStore>();

  await ctx.writeItem('item-1', 'spade');

  void ctx.store.withWriteTransaction(async (tx) => {
    await demoOwner
      .toTables(tx)
      .insertInto('demo_items')
      .values({ id: 'item-2', label: null })
      .execute();

    next.resolve(ctx.store.crash());
  });

  const store = await next.promise;

  await store.withWriteTransaction(async (tx) => {
    await demoOwner
      .toTables(tx)
      .insertInto('demo_items')
      .values({ id: 'item-3', label: null })
      .execute();
  });

  const rows = await store.withReadTransaction((tx) =>
    demoOwner.toTables(tx).selectFrom('demo_items').select('id').orderBy('id').execute(),
  );

  expect(rows).toStrictEqual([{ id: 'item-1' }, { id: 'item-3' }]);
});

test.each([0, 1, 2, 3, 4, 5, 6, 7, 8])(
  '#crash lets no commit hook run after it, %i promise steps after the work ends',
  async (steps) => {
    const ctx = await setupTest();

    const next = Promise.withResolvers<TestStore>();
    const seen: string[] = [];

    void ctx.store.withWriteTransaction((tx) => {
      tx.queueCommitHook(() => {
        seen.push('hook');
      });

      void (async () => {
        for (let step = 0; step < steps; step += 1) {
          await Promise.resolve();
        }

        seen.push('crash');
        next.resolve(ctx.store.crash());
      })();

      return Promise.resolve();
    });

    await next.promise;

    // The in-memory store answers with no I/O, so one turn of the event loop ends its work.
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(seen.at(-1)).toBe('crash');
  },
);

test('#crash leaves every later call unanswered, close included', async () => {
  const ctx = await setupTest();

  const seen: string[] = [];

  ctx.store.crash();

  const settle = async (name: string, call: Promise<unknown>): Promise<void> => {
    await Promise.allSettled([call]);

    seen.push(name);
  };

  void settle('write', ctx.writeItem('item-1', null));
  void settle('scrub', ctx.store.scrub());
  void settle('close', ctx.store.close());

  // The in-memory store answers with no I/O, so one turn of the event loop ends its work.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(seen).toStrictEqual([]);
});

test('#crash refuses a store that has crashed', async () => {
  const ctx = await setupTest();

  ctx.store.crash();

  expect(() => ctx.store.crash()).toThrow('this store has crashed');
});

test.each([
  {
    method: 'readMigrations',
    expected: {
      ran: 1,
      pending: 0,
      refusal: {
        kind: 'refused',
        reason: 'untracked-schema',
        owner: 'shed',
        detail: expect.any(String),
      },
    },
  },
  {
    method: 'runMigrations',
    expected: {
      kind: 'refused',
      reason: 'untracked-schema',
      owner: 'shed',
      detail: expect.any(String),
    },
  },
] as const)(
  'it refuses an untracked table in $method even for an owner with no migrations',
  async (row) => {
    const installed = await createTestStore([demoOwner]);

    using damaged = Database.deserialize(installed.readBytes());

    damaged.run('create table shed_items (id text)');

    const store = await createTestStore([], { bytes: damaged.serialize() });

    const declared = [demoOwner, { name: 'shed', migrations: [] }];

    const result = await store[row.method](declared, 2000);

    expect(result).toStrictEqual(row.expected);
  },
);
