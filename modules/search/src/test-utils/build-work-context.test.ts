import { expect, test } from 'bun:test';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { buildWorkContext } from './build-work-context.ts';

async function setupTest() {
  const store = await createTestStore([EVENTS_OWNER]);

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const log = openEventLog({
    keyRing,
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [
      {
        name: 'garden',
        kinds: ['garden.planted'],
        apply: () => {},
        forget: () => {},
        clear: () => {},
      },
    ],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  await store.withWriteTransaction((tx) =>
    log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'garden.planted',
      subject: { type: 'garden.bed', id: 'bed-1' },
      payload: { text: 'the boiler cupboard' },
    }),
  );

  return { context: buildWorkContext(store, log.derived) };
}

test('it stores a derived attachment in a write, runs the commit hook, and reads it back', async () => {
  const ctx = await setupTest();

  const committed: string[] = [];

  const stored = await ctx.context.write((tx) => {
    tx.afterCommit(() => {
      committed.push('e-1');
    });

    return tx.derived.put({
      eventID: 'e-1',
      name: 'search.vectors',
      producer: 'fake-encoder-1',
      bytes: new Uint8Array([1, 2]),
    });
  });

  const read = await ctx.context.read((tx) => tx.derived.read('e-1', 'search.vectors'));

  expect({ stored, committed, read }).toStrictEqual({
    stored: 'stored',
    committed: ['e-1'],
    read: { kind: 'present', producer: 'fake-encoder-1', bytes: new Uint8Array([1, 2]) },
  });
});
