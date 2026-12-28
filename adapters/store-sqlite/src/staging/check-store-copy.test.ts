import { expect, onTestFinished, test } from 'bun:test';
import { copyFileSync, readdirSync, statSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { seedLostKey } from '@heynixie/events/test-utils';
import { createTempDir } from '@zgeoff/testing/fs';
import { BARN_ROOT_KEY, startBarnHost } from '../test-utils/start-barn-host.ts';
import { writeDamagedPage } from '../test-utils/write-damaged-page.ts';
import { checkStoreCopy } from './check-store-copy.ts';
import { copyStore } from './copy-store.ts';

async function setupTest() {
  const folder = createTempDir('nixie-copy-check').path;

  const barn = await startBarnHost({
    path: join(folder, 'barn.db'),
    atMs: 5000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  onTestFinished(async () => {
    await barn.stop();
  });

  const ids = {
    uuid: () => crypto.randomUUID(),
    bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
  };

  await barn.capability.act('barn.note', { note: 'The hens are in.' });

  return {
    folder,

    // Takes the key of the note above, and leaves its words sealed.
    loseKey: async () => {
      const eventID = await barn.store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'barn.noted')
          .executeTakeFirstOrThrow();

        return row.event_id;
      });

      await seedLostKey(barn.store, eventID);
    },
    note: (note: string) => barn.capability.act('barn.note', { note }),
    copy: (name: string) =>
      copyStore(barn.store, {
        folder: join(folder, name),
        clock: { now: () => 9000, sleep: () => Promise.resolve() },
        ids,
      }),
    check: (name: string, rootKey = BARN_ROOT_KEY) =>
      checkStoreCopy(join(folder, name), {
        storePath: join(folder, 'barn.db.checking'),
        keyRing: openLocalKeyRing(rootKey),
        sample: 20,
        ids,
        log: () => {},
        listKeptFiles: undefined,
      }),
  };
}

test('it opens a copy with no file service and leaves nothing behind', async () => {
  const ctx = await setupTest();

  await ctx.copy('saved');

  const checked = await ctx.check('saved');

  expect({
    checked,
    copy: readdirSync(join(ctx.folder, 'saved')).toSorted(),
    left: readdirSync(ctx.folder).filter((name) => name.includes('checking')),
  }).toStrictEqual({
    checked: { kind: 'opens', keptFiles: [] },
    copy: ['keys.db', 'nixie.db'],
    left: [],
  });
});

test('it finds a copy broken when its root key is another', async () => {
  const ctx = await setupTest();

  await ctx.copy('saved');

  const checked = await ctx.check('saved', new Uint8Array(32).fill(4));

  expect(checked).toStrictEqual({
    kind: 'broken',
    reason: "this nixie's root key doesn't open the copy",
  });
});

test('it finds a copy broken when a sealed value has lost its key', async () => {
  const ctx = await setupTest();

  await ctx.loseKey();
  await ctx.copy('saved');

  const checked = await ctx.check('saved');

  expect(checked).toStrictEqual({
    kind: 'broken',
    reason: expect.stringMatching(/^1 of \d+ sealed values don't open$/u),
  });
});

test.each([
  { name: 'an index of the data', file: 'nixie.db', damaged: 'events_log_subject' },
  { name: 'the keys', file: 'keys.db', damaged: 'events_keys' },
])('it finds a copy broken when a page of $name is damaged', async (row) => {
  const ctx = await setupTest();

  await ctx.copy('saved');

  writeDamagedPage(join(ctx.folder, 'saved', row.file), row.damaged);

  const checked = await ctx.check('saved');

  expect(checked).toStrictEqual({
    kind: 'broken',
    reason: expect.stringMatching(new RegExp(`^the ${row.file} is damaged: `, 'u')),
  });
});

test.each([
  { file: 'nixie.db', cutBytes: 1 },
  { file: 'nixie.db', cutBytes: 50 },
  { file: 'nixie.db', cutBytes: 300 },
  { file: 'nixie.db', cutBytes: 5000 },
  { file: 'keys.db', cutBytes: 1 },
  { file: 'keys.db', cutBytes: 50 },
  { file: 'keys.db', cutBytes: 300 },
  { file: 'keys.db', cutBytes: 5000 },
])('it finds a copy broken when $file lost its last $cutBytes bytes', async (row) => {
  const ctx = await setupTest();

  await ctx.copy('saved');

  const path = join(ctx.folder, 'saved', row.file);

  truncateSync(path, statSync(path).size - row.cutBytes);

  const checked = await ctx.check('saved');

  expect(checked).toStrictEqual({
    kind: 'broken',
    reason: expect.stringMatching(
      new RegExp(
        `^the ${row.file} is damaged: the file was cut short, to \\d+ of its \\d+ bytes$`,
        'u',
      ),
    ),
  });
});

test('it finds a copy broken when its keys are older than its data', async () => {
  const ctx = await setupTest();

  await ctx.copy('first');
  await ctx.note('The gate is shut.');
  await ctx.copy('second');

  copyFileSync(join(ctx.folder, 'first', 'keys.db'), join(ctx.folder, 'second', 'keys.db'));

  const checked = await ctx.check('second');

  expect(checked).toStrictEqual({
    kind: 'broken',
    reason: "the keys and the data don't join: apart-older",
  });
});
