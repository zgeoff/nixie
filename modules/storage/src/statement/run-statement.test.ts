import { expect, test } from 'bun:test';
import { createTestStore } from '../test-utils/create-test-store.ts';
import { demoOwner, seedItems, seedItemsOrRollBack } from '../test-utils/demo-owner.ts';
import { readRejection } from '../test-utils/read-rejection.ts';
import { isStatementFailure } from './run-statement.ts';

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
