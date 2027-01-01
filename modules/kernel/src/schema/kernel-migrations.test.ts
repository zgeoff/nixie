import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import { KERNEL_OWNER } from './kernel-owner.ts';

async function setupTest() {
  const store = await createTestStore([KERNEL_OWNER]);

  return {
    writeAction: (actionID: string, operation: string, onceKey: string | null) =>
      store.withWriteTransaction((tx) =>
        sql`INSERT INTO kernel_actions
          (action_id, short_id, operation, actor_id, cause, input_digest, asked_at_ms, state,
            once_key, started_event_id)
          VALUES (${actionID}, ${actionID}, ${operation}, 'keeper', '[]', 'digest', 1, 'started',
            ${onceKey}, ${actionID})`.execute(KERNEL_OWNER.toTables(tx)),
      ),
    readActions: () =>
      store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select(['action_id', 'holds_result', 'routine', 'started_seq'])
          .orderBy('action_id')
          .execute(),
      ),
  };
}

test('it accepts repeated actions without a once key and gives each action its defaults', async () => {
  const ctx = await setupTest();

  await ctx.writeAction('a-1', 'garden.water', null);
  await ctx.writeAction('a-2', 'garden.water', null);

  const actions = await ctx.readActions();

  expect(actions).toStrictEqual([
    { action_id: 'a-1', holds_result: 0, routine: 0, started_seq: 0 },
    { action_id: 'a-2', holds_result: 0, routine: 0, started_seq: 0 },
  ]);
});

test('it refuses repeated actions with the same operation and once key', async () => {
  const ctx = await setupTest();

  await ctx.writeAction('a-1', 'garden.water', 'west');
  await ctx.writeAction('a-2', 'garden.mulch', 'west');

  await expect(ctx.writeAction('a-3', 'garden.water', 'west')).rejects.toThrow(
    /UNIQUE constraint failed: kernel_actions\.operation, kernel_actions\.once_key/u,
  );
});
