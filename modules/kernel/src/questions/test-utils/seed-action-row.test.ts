import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { HARNESS_OWNER } from './harness-owner.ts';
import {
  seedActionChange,
  seedActionRemoval,
  seedActionRow,
  seedReceiverWrite,
} from './seed-action-row.ts';

async function setupTest() {
  const store = await createTestStore([HARNESS_OWNER]);

  return {
    write: store.withWriteTransaction,
    readActions: () =>
      store.withReadTransaction((tx) =>
        HARNESS_OWNER.toTables(tx).selectFrom('test_actions').selectAll().execute(),
      ),
    readReceiverWrites: () =>
      store.withReadTransaction((tx) =>
        HARNESS_OWNER.toTables(tx).selectFrom('test_receiver_writes').selectAll().execute(),
      ),
  };
}

test('#seedActionRow writes the action row it is given', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    seedActionRow(tx, {
      action_id: 'action-1',
      short_id: 'a1',
      operation: 'reminders.set',
      actor_json: '{"id":"assistant","label":"Assistant"}',
      cause_json: '[]',
      asked_at_ms: 1000,
      input_json: '{"text":"water the ferns"}',
      result_json: '{"kind":"failed"}',
      runs: 0,
    }),
  );

  const actions = await ctx.readActions();

  expect(actions).toStrictEqual([
    {
      action_id: 'action-1',
      short_id: 'a1',
      operation: 'reminders.set',
      actor_json: '{"id":"assistant","label":"Assistant"}',
      cause_json: '[]',
      asked_at_ms: 1000,
      input_json: '{"text":"water the ferns"}',
      result_json: '{"kind":"failed"}',
      runs: 0,
    },
  ]);
});

test('#seedActionChange changes only the named action', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    for (const actionID of ['action-1', 'action-2']) {
      await seedActionRow(tx, {
        action_id: actionID,
        short_id: actionID,
        operation: 'reminders.set',
        actor_json: '{}',
        cause_json: '[]',
        asked_at_ms: 1000,
        input_json: '{}',
        result_json: '{}',
        runs: 0,
      });
    }
  });

  await ctx.write((tx) => seedActionChange(tx, 'action-2', { runs: 1, input_json: null }));

  const actions = await ctx.readActions();

  expect(actions.map((row) => [row.action_id, row.runs, row.input_json])).toStrictEqual([
    ['action-1', 0, '{}'],
    ['action-2', 1, null],
  ]);
});

test('#seedActionRemoval deletes the named action', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) =>
    seedActionRow(tx, {
      action_id: 'action-1',
      short_id: 'a1',
      operation: 'reminders.set',
      actor_json: '{}',
      cause_json: '[]',
      asked_at_ms: 1000,
      input_json: '{}',
      result_json: '{}',
      runs: 0,
    }),
  );

  await ctx.write((tx) => seedActionRemoval(tx, 'action-1'));

  const actions = await ctx.readActions();

  expect(actions).toStrictEqual([]);
});

test('#seedReceiverWrite records the action a receiver wrote for', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => seedReceiverWrite(tx, 'action-1'));

  const writes = await ctx.readReceiverWrites();

  expect(writes).toStrictEqual([{ notice_action_id: 'action-1' }]);
});
