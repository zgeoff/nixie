import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES, openEventLog, openLocalKeyRing } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { startBarnHost } from '../test-utils/start-barn-host.ts';
import type { BarnPlan } from '../test-utils/start-barn-host.ts';
import { COPY_FILES } from '../write-store-copy.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-cut-copy-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const start = async (name: string, atMs: number, more: Partial<BarnPlan> = {}) => {
    const barn = await startBarnHost({
      path: join(folder, name),
      atMs,
      retry: { kind: 'never' },
      post: () => Promise.resolve('posted'),
      isUpgradeCopied: true,
      ...more,
    });

    onTestFinished(async () => {
      await barn.stop();
    });

    return barn;
  };

  // Each upgrade copy beside the store that still holds its keys, whole or cut short.
  const readCopiesWithKeys = () =>
    readdirSync(folder).filter(
      (name) =>
        name.startsWith('nixie.db.schema-') && existsSync(join(folder, name, COPY_FILES.apart)),
    );

  return {
    start,

    // A start on a release with one more migration, whose copy of the store stops once both files are
    // written and before the copy gets its name.
    startCutUpgrade: (atMs: number) =>
      start('nixie.db', atMs, {
        sheds: 1,
        wrap: (store) => ({
          ...store,
          writeCopy: async (request) => {
            await store.writeCopy(request);

            throw new Error('the copy was cut short');
          },
        }),
      }),

    // The same upgrade in a process of its own, killed at that point. Gives the signal that ended it.
    killUpgrade: async (sheds: number) => {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, '../test-utils/run-upgrade-child.ts'),
          JSON.stringify({ path: join(folder, 'nixie.db'), sheds }),
        ],
        { stdout: 'inherit', stderr: 'inherit' },
      );

      await child.exited;

      return child.signalCode;
    },

    readCopiesWithKeys,

    // The files of each upgrade copy beside the store, whole or cut short, in name order.
    readCopies: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .toSorted()
        .map((name) => ({
          isWhole: !name.endsWith('.partial'),
          files: readdirSync(join(folder, name)).toSorted(),
        })),

    // What each kept note says in an upgrade copy that holds its keys, opened with the root key. None
    // when no copy does.
    readCopiedNotes: async () => {
      const [copy] = readCopiesWithKeys();

      if (copy === undefined) {
        return [];
      }

      const joined = await restoreStoreCopy({
        dataPath: join(folder, copy, COPY_FILES.data),
        apartPath: join(folder, copy, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, 'joined.db'),
        lineID: crypto.randomUUID(),
      });

      invariant(joined.kind === 'joined', `the copy did not join: ${joined.kind}`);

      const opened = await openSqliteStore(join(folder, 'joined.db'), { log: () => {} });

      invariant(opened.kind === 'opened', `the copy did not open: ${opened.kind}`);
      onTestFinished(() => opened.store.close());

      const log = openEventLog({
        keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 9)),
        ids: {
          uuid: () => crypto.randomUUID(),
        },
        projections: [],
        inMemory: [],
      });

      return opened.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'barn.noted')
          .execute();

        const payloads = await log.readPayloads(
          tx,
          rows.map((row) => row.event_id),
        );

        return [...payloads.values()];
      });
    },
  };
}

test('it leaves no upgrade copy with keys after a good start, when the copy itself was cut short', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await original.stop();

  await expect(ctx.startCutUpgrade(2000)).rejects.toThrow('the copy was cut short');

  await ctx.start('nixie.db', 3000);

  expect(ctx.readCopiesWithKeys()).toStrictEqual([]);
});

test('it leaves no words of a note you forget after a good start in an upgrade copy that was cut short', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);
  const noted = await original.capability.act('barn.note', { note: 'the gate code' });

  invariant(noted.kind === 'done', `the note was not kept: ${noted.kind}`);

  await original.stop();

  await expect(ctx.startCutUpgrade(2000)).rejects.toThrow('the copy was cut short');

  const live = await ctx.start('nixie.db', 3000);

  await live.capability.act('kernel.forget', { subject: { type: 'barn.note', id: noted.value } });
  await live.stop();

  const notes = await ctx.readCopiedNotes();

  expect(notes).toStrictEqual([]);
});

test('it removes the copy of a killed upgrade at the next good start, and keeps the whole copy beside it', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await original.stop();

  const upgraded = await ctx.start('nixie.db', 2000, { sheds: 1 });

  await upgraded.stop();

  const exit = await ctx.killUpgrade(2);

  const left = ctx.readCopies();

  await ctx.start('nixie.db', 3000, { sheds: 1 });

  expect({ exit, left, after: ctx.readCopies() }).toStrictEqual({
    exit: 'SIGKILL',
    left: [
      { isWhole: true, files: ['nixie.db'] },
      { isWhole: false, files: ['keys.db', 'nixie.db'] },
    ],
    after: [{ isWhole: true, files: ['nixie.db'] }],
  });
});
