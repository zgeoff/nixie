import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { isStatementFailure, isStoreFailure } from './run-statement.ts';
import { createTestStore } from './test-utils/create-test-store.ts';
import { demoOwner, seedItems, seedItemsOrRollBack } from './test-utils/demo-owner.ts';
import { readRejection } from './test-utils/read-rejection.ts';

test('#isStatementFailure tells the failure of a statement from an error that the work threw', async () => {
  const store = await createTestStore([demoOwner]);

  const item = { id: 'i-1', label: null };

  const failed = await readRejection(
    store.withWriteTransaction((tx) => seedItems(demoOwner.toTables(tx), [item, item])),
  );

  const refused = await readRejection(
    store.withWriteTransaction(() => Promise.reject(new Error('the label is missing'))),
  );

  expect({
    failed: isStatementFailure(failed),
    refused: isStatementFailure(refused),
  }).toStrictEqual({ failed: true, refused: false });
});

test('#isStoreFailure tells a store that refuses a write from a statement that is wrong by itself', async () => {
  const store = await createTestStore([demoOwner]);

  const item = { id: 'i-1', label: null };

  const clashed = await readRejection(
    store.withWriteTransaction((tx) => seedItems(demoOwner.toTables(tx), [item, item])),
  );

  const misnamed = await readRejection(
    store.withWriteTransaction((tx) =>
      sql`select * from no_such_table`.execute(demoOwner.toTables(tx)),
    ),
  );

  await store.withWriteTransaction((tx) =>
    sql`create trigger jam before insert on demo_items begin select raise(abort, 'full'); end`.execute(
      demoOwner.toTables(tx),
    ),
  );

  const refused = await readRejection(
    store.withWriteTransaction((tx) => seedItems(demoOwner.toTables(tx), item)),
  );

  expect({
    clashed: isStoreFailure(clashed),
    misnamed: isStoreFailure(misnamed),
    refused: isStoreFailure(refused),
    thrown: isStoreFailure(new Error('the label is missing')),
  }).toStrictEqual({ clashed: false, misnamed: false, refused: true, thrown: false });
});

test('#isStatementFailure knows a savepoint that failed because the database undid the whole write', async () => {
  const store = await createTestStore([demoOwner]);

  const caught: unknown[] = [];
  const item = { id: 'i-1', label: null };

  await store.withWriteTransaction((tx) => seedItems(demoOwner.toTables(tx), item));

  // A clash ends the transaction under the savepoint, as a full disk can.
  await readRejection(
    store.withWriteTransaction(async (tx) => {
      const error = await readRejection(
        tx.withSavepoint((inner) => seedItemsOrRollBack(demoOwner.toTables(inner), item)),
      );

      caught.push(error);
    }),
  );

  expect(caught.map((error) => isStatementFailure(error))).toStrictEqual([true]);
});
