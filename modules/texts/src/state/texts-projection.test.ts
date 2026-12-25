import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { TEXTS_MIGRATIONS } from '../schema/texts-migrations.ts';
import type { TextsTables } from '../types.ts';
import { textsProjection } from './texts-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<TextsTables>('texts', TEXTS_MIGRATIONS),
    projection: textsProjection,
    readRows: (db) => db.selectFrom('texts_texts').selectAll().orderBy('seq').execute(),
  });

  const arrived = { type: 'texts.text', id: 'txt-1' };

  return {
    ...store,
    arrived,
    arrive: () =>
      store.append(
        {
          kind: 'texts.arrived',
          subject: arrived,
          clear: { providerID: 'SM1', receivedAtMs: 1000, numberID: 'num-1' },
          payload: { from: '+15550100001', body: 'Hi' },
        },
        2000,
      ),
    send: () =>
      store.append(
        {
          kind: 'texts.sent',
          subject: { type: 'texts.text', id: 'txt-2' },
          clear: { providerID: null, sentAtMs: 3000 },
          payload: { to: '+15550100001', body: 'Hello' },
        },
        3000,
      ),
  };
}

test('it keeps a row for each text that arrived or went', async () => {
  const ctx = await setupTest();
  const arrived = await ctx.arrive();
  const sent = await ctx.send();
  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    {
      text_id: 'txt-1',
      seq: arrived.seq,
      direction: 'in' as const,
      provider_id: 'SM1',
      at_ms: 1000,
      number_id: 'num-1',
      event_id: arrived.eventID,
    },
    {
      text_id: 'txt-2',
      seq: sent.seq,
      direction: 'out' as const,
      provider_id: null,
      at_ms: 3000,
      number_id: null,
      event_id: sent.eventID,
    },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});

test("it keeps the provider's ID of a forgotten text, and loses the way to its words", async () => {
  const ctx = await setupTest();
  const arrived = await ctx.arrive();

  await ctx.erase({ subject: ctx.arrived });

  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    text_id: 'txt-1',
    seq: arrived.seq,
    direction: 'in' as const,
    provider_id: 'SM1',
    at_ms: 1000,
    number_id: 'num-1',
    event_id: null,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
