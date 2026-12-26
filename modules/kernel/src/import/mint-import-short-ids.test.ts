import { expect, test } from 'bun:test';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { mintImportShortIDs } from './mint-import-short-ids.ts';

async function setupTest() {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER]);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [
      { name: 'shed', kinds: ['shed.painted'], apply: () => {}, forget: () => {}, clear: () => {} },
    ],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  return {
    writeEventWithShortID: (shortID: string) =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          eventID: crypto.randomUUID(),
          atMs: 1000,
          actorID: 'importer',
          kind: 'shed.painted',
          subject: { type: 'shed.wall', id: 'north' },
          shortID,
          payload: {},
        }),
      ),
    eraseEvent: (eventID: string) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { eventID }, { actorID: 'importer', atMs: 2000 }),
      ),
    mint: (count: number, draws: number[][]) =>
      store.withReadTransaction(async (tx) => {
        const newShortID = await mintImportShortIDs(tx, log, {
          prefix: 'msg',
          count,
          ids: { bytes: () => Uint8Array.from(draws.shift() ?? []) },
        });

        return Array.from({ length: count }, () => newShortID());
      }),
  };
}

test('it draws a new short ID when the first one it draws is already in use in the log', async () => {
  const ctx = await setupTest();

  await ctx.writeEventWithShortID('msg_0123');

  const minted = await ctx.mint(1, [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
  ]);

  expect(minted).toStrictEqual(['msg_4567']);
});

test('it draws a new short ID when the first one it draws still names an erased subject', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeEventWithShortID('msg_0123');

  await ctx.eraseEvent(written.eventID);

  const minted = await ctx.mint(1, [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
  ]);

  expect(minted).toStrictEqual(['msg_4567']);
});

test('it draws a new short ID when an earlier draw already took the one it draws', async () => {
  const ctx = await setupTest();

  const minted = await ctx.mint(2, [
    [0, 1, 2, 3],
    [0, 1, 2, 3],
    [4, 5, 6, 7],
  ]);

  expect(minted).toStrictEqual(['msg_0123', 'msg_4567']);
});
