import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { DAY_MS } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';
import { readSeen } from './read-seen.ts';
import { writeSeen } from './write-seen.ts';
import type { SeenItem } from './write-seen.ts';

async function setupTest() {
  const host = await startGoogleHost({ keepSeenMs: 90 * DAY_MS });

  await host.setClient();

  const accountID = await host.connect({ subject: '1001', address: 'robin@library.example' });

  const run = host.getHost();
  const feature = host.getFeature().feature;

  return {
    ...host,
    accountID,
    see: (changed: Partial<SeenItem<'google.message'>> = {}) =>
      run.write(feature, (tx) =>
        writeSeen(
          tx,
          {
            type: 'google.message',
            accountID,
            googleID: '18c2',
            version: '1',
            facts: { subject: 'The orchard ladder' },
            ...changed,
          },
          90 * DAY_MS,
        ),
      ),
    read: (itemID: string) => run.read(feature, (tx) => readSeen(tx, itemID)),
    forget: (id: string) => run.write(feature, (tx) => tx.forget({ type: 'google.message', id })),
    countSeen: async () => {
      const events = await run.readOpenedLog();

      return events.filter((event) => event.envelope.kind === 'google.seen').length;
    },
  };
}

test('it keeps what a card needs of an item, under one ID', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();
  const again = await ctx.see();
  const item = await ctx.read(itemID);
  const count = await ctx.countSeen();

  expect(again).toBe(itemID);
  expect(count).toBe(1);

  expect(item).toStrictEqual({
    type: 'google.message',
    accountID: ctx.accountID,
    googleID: '18c2',
    version: '1',
    facts: { subject: 'The orchard ladder' },
  });
});

test('it keeps an item afresh once it changed', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();
  const changed = await ctx.see({ version: '2', facts: { subject: 'The long ladder' } });
  const item = await ctx.read(itemID);

  expect(changed).toBe(itemID);
  expect(item).toMatchObject({ version: '2', facts: { subject: 'The long ladder' } });
});

test('it gives two items of an account IDs of their own', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();
  const other = await ctx.see({ googleID: '18c3' });

  expect(other).not.toBe(itemID);
});

test('it keeps an unchanged item longer when nixie shows it in the second half of its time', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();

  await ctx.advance(44 * DAY_MS);
  await ctx.see();

  const early = await ctx.countSeen();

  await ctx.advance(2 * DAY_MS);
  await ctx.see();
  await ctx.advance(80 * DAY_MS);

  const late = await ctx.countSeen();
  const item = await ctx.read(itemID);

  expect({ early, late }).toStrictEqual({ early: 1, late: 2 });
  expect(item).toMatchObject({ googleID: '18c2' });
});

test('it drops the words of an item once its time is over, and shows it again under the same ID', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();

  await ctx.advance(92 * DAY_MS);

  const dropped = await ctx.read(itemID);
  const again = await ctx.see();
  const item = await ctx.read(itemID);

  expect(dropped).toBeNull();
  expect(again).toBe(itemID);
  expect(item).toMatchObject({ googleID: '18c2' });
});

test('it gives an item that you forgot a new ID when it shows again', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();

  await ctx.forget(itemID);

  const forgotten = await ctx.read(itemID);
  const again = await ctx.see();

  expect(forgotten).toBeNull();
  expect(again).not.toBe(itemID);
});

test('it loses every trace of an item with its account', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.see();

  const traces = await forgetAndReadTraces(ctx.getHost(), {
    words: 'The orchard ladder',
    forget: async () => {
      await ctx.act('google.forget-account', { accountID: ctx.accountID });
      await ctx.settle();
    },
  });

  const item = await ctx.read(itemID);

  expect(traces.after).toStrictEqual([]);
  expect(item).toBeNull();
});
