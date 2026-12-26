import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { GOOGLE_MIGRATIONS } from '../schema/google-migrations.ts';
import type { GoogleTables } from '../types.ts';
import { itemsProjection } from './items-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<GoogleTables>('google', GOOGLE_MIGRATIONS),
    projection: itemsProjection,
    readRows: (db) => db.selectFrom('google_items').selectAll().execute(),
  });

  return {
    ...store,
    see: (version: string, atMs: number) =>
      store.append(
        {
          kind: 'google.seen',
          subject: { type: 'google.message', id: 'msg-1' },
          clear: { accountID: 'acc-1', digest: 'digest-1', version },
          payload: { googleID: '18c2', facts: {} },
        },
        atMs,
      ),
  };
}

test('it keeps the latest version of an item, also when the words of an older one go', async () => {
  const ctx = await setupTest();
  const first = await ctx.see('1', 1000);
  const latest = await ctx.see('2', 2000);

  await ctx.erase({ eventID: first.eventID });

  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    item_id: 'msg-1',
    type: 'google.message' as const,
    account_id: 'acc-1',
    digest: 'digest-1',
    version: '2',
    seq: latest.seq,
    event_id: latest.eventID,
    shown_at_ms: 2000,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
