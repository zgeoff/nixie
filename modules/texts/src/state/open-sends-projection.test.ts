import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { TEXTS_MIGRATIONS } from '../schema/texts-migrations.ts';
import type { TextsTables } from '../types.ts';
import { openSendsProjection } from './open-sends-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<TextsTables>('texts', TEXTS_MIGRATIONS),
    projection: openSendsProjection,
    readRows: (db) => db.selectFrom('texts_open_sends').selectAll().orderBy('send_id').execute(),
  });

  return {
    ...store,
    begin: (sendID: string) =>
      store.append(
        {
          kind: 'texts.send-began',
          subject: { type: 'texts.send', id: sendID },
          clear: { actionID: `action-of-${sendID}`, digest: 'digest-1' },
        },
        1000,
      ),
    end: (sendID: string) =>
      store.append(
        {
          kind: 'texts.send-ended',
          subject: { type: 'texts.send', id: sendID },
          clear: { actionID: `action-of-${sendID}` },
        },
        2000,
      ),
  };
}

test('it keeps a row for each send that began, until the send ends', async () => {
  const ctx = await setupTest();

  await ctx.begin('tsn-1');
  await ctx.begin('tsn-2');
  await ctx.end('tsn-1');

  const rows = await ctx.readLiveAndRebuilt();

  const open = { send_id: 'tsn-2', action_id: 'action-of-tsn-2', digest: 'digest-1' };

  expect(rows).toStrictEqual({ live: [open], rebuilt: [open] });
});
