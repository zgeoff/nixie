import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { listOwnerSchemas } from '../../host/list-owner-schemas.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { seedStartedSend } from './seed-started-send.ts';

async function setupTest() {
  const store = await createTestStore(listOwnerSchemas([]));

  return {
    seedStartedSend: (sendID: string, operation: string) =>
      store.withWriteTransaction((tx) => seedStartedSend(tx, sendID, operation)),
    readSends: () =>
      store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_sends')
          .select(['send_id', 'operation', 'state', 'attempts', 'outcome_event_id'])
          .execute(),
      ),
  };
}

test('it seeds a send whose attempt started and has no outcome', async () => {
  const ctx = await setupTest();

  await ctx.seedStartedSend('send-17', 'orchard.post');

  const sends = await ctx.readSends();

  expect(sends).toStrictEqual([
    {
      send_id: 'send-17',
      operation: 'orchard.post',
      state: 'attempting',
      attempts: 1,
      outcome_event_id: null,
    },
  ]);
});
