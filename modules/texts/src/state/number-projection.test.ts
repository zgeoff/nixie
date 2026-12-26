import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { TEXTS_MIGRATIONS } from '../schema/texts-migrations.ts';
import type { TextsTables } from '../types.ts';
import { numberProjection } from './number-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<TextsTables>('texts', TEXTS_MIGRATIONS),
    projection: numberProjection,
    readRows: (db) => db.selectFrom('texts_number').selectAll().execute(),
  });

  const subject = { type: 'texts.number', id: 'num-1' };

  return {
    ...store,
    connect: (actionID: string) =>
      store.append(
        {
          kind: 'texts.connected',
          subject,
          clear: { secretRef: 'sec-1', actionID, startsAtMs: 1000 },
          payload: { number: '+15550100002', accountID: 'AC1234' },
        },
        1000,
      ),
    poll: (placeMs: number) =>
      store.append({ kind: 'texts.polled', subject, clear: { placeMs } }, placeMs),
    disconnect: () => store.append({ kind: 'texts.disconnected', subject }, 9000),
  };
}

test('it keeps the place of the poll when the number takes a new key', async () => {
  const ctx = await setupTest();
  const first = await ctx.connect('act-1');

  await ctx.poll(5000);

  const again = await ctx.connect('act-2');
  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    number_id: 'num-1',
    event_id: again.eventID,
    secret_ref: 'sec-1',
    connected_by: 'act-2',
    since_seq: first.seq,
    starts_at_ms: 1000,
    place_ms: 5000,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it keeps no number once it is disconnected', async () => {
  const ctx = await setupTest();

  await ctx.connect('act-1');
  await ctx.disconnect();

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});
