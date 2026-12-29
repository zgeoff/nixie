import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import type { Migration, Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES, writeStoreCopy } from '../write-store-copy.ts';
import { UPGRADE_COPY_COLUMN } from './constants.ts';
import { readStoreNames } from './read-store-names.ts';
import { removeUpgradeLeftovers } from './remove-upgrade-leftovers.ts';
import { writeUpgradeCopy } from './write-upgrade-copy.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-upgrade-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const stores: Store[] = [];

  onTestFinished(async () => {
    await Promise.all(stores.map((store) => store.close()));
  });

  const openStore = async (name: string) => {
    const opened = await openSqliteStore(join(folder, name), { log: () => {} });

    invariant(opened.kind === 'opened', 'the store opened');

    stores.push(opened.store);

    return opened.store;
  };

  // The log's own migrations come first, so a copy's version counts them too.
  const logVersion = EVENTS_OWNER.migrations.length;
  const volume = { freeBytes: Number.MAX_SAFE_INTEGER };
  const lines: { readonly event: string; readonly copy: unknown; readonly why: unknown }[] = [];
  const clock = { now: () => 2000, sleep: () => Promise.resolve() };

  // The log and a shed owner with this many migrations, so each count past the last upgrades.
  const runSheds = (store: Store, count: number) =>
    store.runMigrations(
      [
        EVENTS_OWNER,
        {
          name: 'shed',
          migrations: Array.from({ length: count }, (_, index): Migration => ({
            name: `create-shed-${String(index)}`,
            up: (db) =>
              db.schema
                .createTable(`shed_${String(index)}`)
                .addColumn('id', 'text')
                .execute(),
          })),
        },
      ],
      clock.now(),
    );

  const store = await openStore('nixie.db');

  const writeCopy = (copied: Store, name: string) =>
    writeUpgradeCopy(copied, {
      // Kept as it is given, as NIXIE_DATA_PATH is.
      dataPath: `${folder}/${name}`,
      clock,
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      log: (event, fields = {}) => {
        const copy = fields['copy'];

        lines.push({
          event,
          copy: typeof copy === 'string' ? basename(copy) : copy,
          why: fields['why'],
        });
      },
      readVolume: () => ({ freeBytes: volume.freeBytes, holdsJournals: false }),
    });

  return {
    folder,
    lines,

    // Leaves this many bytes free on the volume that holds the store.
    fillVolume: (freeBytes: number) => {
      volume.freeBytes = freeBytes;
    },

    // The size of the data file of the newest copy, which is what the store's data takes.
    readCopyBytes: (sheds: number) =>
      statSync(join(folder, `nixie.db.schema-${String(logVersion + sheds)}`, COPY_FILES.data)).size,
    store,
    openStore,
    runSheds,
    writeCopy,

    // Takes this many copies of nixie.db, each for an upgrade that then started well.
    writeEndedCopies: async (count: number) => {
      for (let taken = 0; taken < count; taken += 1) {
        await writeCopy(store, 'nixie.db');

        removeUpgradeLeftovers(readStoreNames(join(folder, 'nixie.db')), []);
      }
    },
    writeBackup: (copied: Store, name: string) =>
      writeStoreCopy(copied, {
        folder: join(folder, name),
        copyID: crypto.randomUUID(),
        takenAtMs: clock.now(),
        apart: KEY_TABLES,
        seqFrom: LOG_SEQ,
        lineID: crypto.randomUUID(),
      }),
    endUpgrade: (name: string) => {
      removeUpgradeLeftovers(readStoreNames(join(folder, name)), []);
    },

    // Restores the copy taken with this many sheds beside the store, and opens it.
    restoreCopy: async (data: string, sheds: number, name: string) => {
      const copy = join(folder, `${data}.schema-${String(logVersion + sheds)}`);

      const restored = await restoreStoreCopy({
        dataPath: join(copy, COPY_FILES.data),
        apartPath: join(copy, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, name),
        lineID: crypto.randomUUID(),
      });

      invariant(restored.kind === 'joined', `the copy did not restore: ${restored.kind}`);

      return openStore(name);
    },

    // Each copy beside nixie.db by the sheds it holds, in order, with its files. Of two copies with
    // the same sheds, the one taken first comes first.
    readCopies: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .toSorted((left, right) => left.length - right.length || left.localeCompare(right))
        .map((name) => ({
          sheds: Number(name.slice('nixie.db.schema-'.length).split('-')[0]) - logVersion,
          files: readdirSync(join(folder, name)).toSorted(),
        }))
        .toSorted((left, right) => left.sheds - right.sheds),

    // What each copy taken with one shed adds to the name of the first.
    readCopyNames: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .map((name) => name.slice(`nixie.db.schema-${String(logVersion + 1)}`.length))
        .toSorted(),

    // The version in the name of a copy taken with this many sheds.
    toVersion: (sheds: number) => logVersion + sheds,

    // The copies' folders by the date of each data file, newest first, as ls -t lists them.
    readNamesByDate: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .map((name) => ({
          name,
          writtenAtMs: statSync(join(folder, name, COPY_FILES.data)).mtimeMs,
        }))
        .toSorted((left, right) => right.writtenAtMs - left.writtenAtMs)
        .map((copy) => copy.name),

    // The data file of the first copy taken with this many sheds.
    readCopyData: (sheds: number) =>
      readFileSync(join(folder, `nixie.db.schema-${String(logVersion + sheds)}`, COPY_FILES.data)),
    readHasFirstCopy: (sheds: number) =>
      existsSync(join(folder, `nixie.db.schema-${String(logVersion + sheds)}`)),
    readHasMark: () => existsSync(join(folder, 'nixie.db.upgrading')),

    // What a kill while the mark was written leaves: a mark cut short.
    writeCutMark: () => {
      writeFileSync(join(folder, 'nixie.db.upgrading'), '{"version":1,"fol');
    },

    removeMark: () => {
      rmSync(join(folder, 'nixie.db.upgrading'));
    },
    readShedsOf: async (restored: Store) => {
      const read = await restored.readMigrations([]);

      return read.ran - logVersion;
    },
  };
}

test('it keeps an ordinary backup under a schema name through upgrade copy rotation', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);

  const backup = `nixie.db.schema-${String(ctx.toVersion(1))}`;

  await ctx.writeBackup(ctx.store, backup);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(ctx.store, 2);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(ctx.store, 3);

  const refused = await ctx.writeCopy(ctx.store, 'nixie.db');

  const keys = new Database(join(ctx.folder, backup, COPY_FILES.apart), { readonly: true });

  onTestFinished(() => {
    keys.close();
  });

  expect({
    refused,
    copies: readdirSync(ctx.folder)
      .filter((name) => name.startsWith('nixie.db.schema-'))
      .toSorted(),
    upgradeTag: keys
      .query('select name from pragma_table_info(?) where name = ?')
      .get(COPY_MARK_TABLE, UPGRADE_COPY_COLUMN),
  }).toStrictEqual({
    refused: null,
    copies: [
      backup,
      `nixie.db.schema-${String(ctx.toVersion(2))}`,
      `nixie.db.schema-${String(ctx.toVersion(3))}`,
    ].toSorted(),
    upgradeTag: null,
  });
});

test('it keeps the copy of the last working version while starts on the new one fail', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  // The upgrade changes the store and its start fails, then nixie starts again by itself.
  await ctx.runSheds(ctx.store, 2);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  const copies = ctx.readCopies();

  const restored = await ctx.restoreCopy('nixie.db', 1, 'restored.db');
  const sheds = await ctx.readShedsOf(restored);

  expect({ copies, sheds }).toStrictEqual({
    copies: [{ sheds: 1, files: ['keys.db', 'nixie.db'] }],
    sheds: 1,
  });
});

test('it reuses the copy of a store that a backup gave its line, while starts on the new version fail', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeBackup(ctx.store, 'saved');
  await ctx.writeCopy(ctx.store, 'nixie.db');
  await ctx.runSheds(ctx.store, 2);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  expect(ctx.readCopies()).toStrictEqual([{ sheds: 1, files: ['keys.db', 'nixie.db'] }]);
});

test('it copies the store afresh when the mark was cut short', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');
  await ctx.runSheds(ctx.store, 2);

  ctx.writeCutMark();

  await ctx.writeCopy(ctx.store, 'nixie.db');

  expect(ctx.readCopies()).toStrictEqual([
    { sheds: 1, files: ['keys.db', 'nixie.db'] },
    { sheds: 2, files: ['keys.db', 'nixie.db'] },
  ]);
});

test('it keeps a complete copy once the upgrade ends, and the next upgrade copies again', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');
  await ctx.runSheds(ctx.store, 2);

  ctx.endUpgrade('nixie.db');

  const ended = { copies: ctx.readCopies(), hasMark: ctx.readHasMark() };

  await ctx.writeCopy(ctx.store, 'nixie.db');

  expect({ ended, next: ctx.readCopies() }).toStrictEqual({
    ended: { copies: [{ sheds: 1, files: ['keys.db', 'nixie.db'] }], hasMark: false },
    next: [
      { sheds: 1, files: ['keys.db', 'nixie.db'] },
      { sheds: 2, files: ['keys.db', 'nixie.db'] },
    ],
  });
});

test('it keeps a complete copy whose mark has already gone', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.removeMark();
  ctx.endUpgrade('nixie.db');

  expect(ctx.readCopies()).toStrictEqual([{ sheds: 1, files: ['keys.db', 'nixie.db'] }]);
});

test('it keeps the newest copy and the one before it, each with its keys', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);

  for (const count of [2, 3, 4, 5]) {
    await ctx.writeCopy(ctx.store, 'nixie.db');
    await ctx.runSheds(ctx.store, count);

    ctx.endUpgrade('nixie.db');
  }

  await ctx.writeCopy(ctx.store, 'nixie.db');

  expect(ctx.readCopies()).toStrictEqual([
    { sheds: 4, files: ['keys.db', 'nixie.db'] },
    { sheds: 5, files: ['keys.db', 'nixie.db'] },
  ]);
});

test('it gives the copies of two installations their own lines of history', async () => {
  const ctx = await setupTest();
  const other = await ctx.openStore('other.db');

  await ctx.runSheds(ctx.store, 1);
  await ctx.runSheds(other, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');
  await ctx.writeCopy(other, 'other.db');

  const first = await ctx.restoreCopy('nixie.db', 1, 'first.db');
  const second = await ctx.restoreCopy('other.db', 1, 'second.db');
  const firstMark = await first.readCopyMark();
  const secondMark = await second.readCopyMark();

  invariant(firstMark !== null && secondMark !== null, 'each restored store is a copy');

  expect(firstMark.lines[0]?.lineID).not.toBe(secondMark.lines[0]?.lineID);
});

test('it keeps the older copy with the same count of migrations when restored older data upgrades', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');
  await ctx.runSheds(ctx.store, 2);

  ctx.endUpgrade('nixie.db');

  const older = ctx.readCopyData(1);

  // A restore puts data taken at one shed in place of nixie.db, and its next start upgrades it.
  const restored = await ctx.openStore('restored.db');

  await ctx.runSheds(restored, 1);
  await ctx.writeCopy(restored, 'nixie.db');

  expect({
    copies: ctx.readCopies(),
    isOlderKept: ctx.readCopyData(1).equals(older),
  }).toStrictEqual({
    copies: [
      { sheds: 1, files: ['keys.db', 'nixie.db'] },
      { sheds: 1, files: ['keys.db', 'nixie.db'] },
    ],
    isOlderKept: true,
  });
});

test('it keeps the copy just taken and the newest of those of higher versions, however the data path is written', async () => {
  const ctx = await setupTest();
  const restored = await ctx.openStore('restored.db');

  await ctx.runSheds(restored, 1);

  for (const count of [2, 3, 4]) {
    await ctx.runSheds(ctx.store, count);
    await ctx.writeCopy(ctx.store, 'nixie.db');

    ctx.endUpgrade('nixie.db');
  }

  await ctx.writeCopy(restored, './nixie.db');

  expect(ctx.readCopies()).toStrictEqual([
    { sheds: 1, files: ['keys.db', 'nixie.db'] },
    { sheds: 4, files: ['keys.db', 'nixie.db'] },
  ]);
});

test('it dates the copy just taken newest, beside one of a higher version, and gives it a number no earlier copy of its version had', async () => {
  const ctx = await setupTest();
  const restored = await ctx.openStore('restored.db');

  await ctx.runSheds(restored, 1);

  for (const count of [1, 2]) {
    await ctx.runSheds(ctx.store, count);
    await ctx.writeCopy(ctx.store, 'nixie.db');

    ctx.endUpgrade('nixie.db');
  }

  await ctx.writeCopy(restored, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  expect(ctx.readNamesByDate()).toStrictEqual([
    `nixie.db.schema-${ctx.toVersion(1)}-2`,
    `nixie.db.schema-${ctx.toVersion(2)}`,
  ]);
});

test('it keeps the 2 newest copies when no upgrade ran a migration', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeEndedCopies(5);

  expect(ctx.readCopyNames()).toStrictEqual(['-4', '-5']);
});

test('it keeps the 2 newest copies when two earlier ones share a count of migrations', async () => {
  const ctx = await setupTest();
  const restored = await ctx.openStore('restored.db');

  await ctx.runSheds(ctx.store, 1);
  await ctx.runSheds(restored, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.writeCopy(restored, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(restored, 2);
  await ctx.writeCopy(restored, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(restored, 3);
  await ctx.writeCopy(restored, 'nixie.db');

  expect({ copies: ctx.readCopies(), hasFirst: ctx.readHasFirstCopy(1) }).toStrictEqual({
    copies: [
      { sheds: 2, files: ['keys.db', 'nixie.db'] },
      { sheds: 3, files: ['keys.db', 'nixie.db'] },
    ],
    hasFirst: false,
  });
});

test('it removes the older copies, oldest first, only until the new copy and its upgrade fit', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(ctx.store, 2);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(ctx.store, 3);

  // One older copy is about half of what the upgrade needs.
  ctx.fillVolume(ctx.readCopyBytes(2) * 1.5);

  const refusal = await ctx.writeCopy(ctx.store, 'nixie.db');

  expect({ refusal, copies: ctx.readCopies(), lines: ctx.lines }).toStrictEqual({
    refusal: null,
    copies: [
      { sheds: 2, files: ['keys.db', 'nixie.db'] },
      { sheds: 3, files: ['keys.db', 'nixie.db'] },
    ],
    lines: [
      {
        event: 'store.upgrade_copy_removed',
        copy: `nixie.db.schema-${ctx.toVersion(1)}`,
        why: 'no-room',
      },
    ],
  });
});

test('it refuses an upgrade that would not fit even without the older copies, and removes none', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeCopy(ctx.store, 'nixie.db');

  ctx.endUpgrade('nixie.db');

  await ctx.runSheds(ctx.store, 2);

  ctx.fillVolume(10);

  const refusal = await ctx.writeCopy(ctx.store, 'nixie.db');

  expect({ refusal, copies: ctx.readCopies(), hasMark: ctx.readHasMark() }).toStrictEqual({
    refusal: {
      kind: 'refused',
      reason: 'no-room',
      detail: expect.stringMatching(
        /^the upgrade needs \d+ bytes free on the volume that holds the store, and 10 are free, or \d+ without the older upgrade copies/u,
      ),
    },
    copies: [{ sheds: 1, files: ['keys.db', 'nixie.db'] }],
    hasMark: false,
  });
});

test('it logs each older copy that it removes once the new one is whole', async () => {
  const ctx = await setupTest();

  await ctx.runSheds(ctx.store, 1);
  await ctx.writeEndedCopies(3);

  expect(ctx.lines).toStrictEqual([
    {
      event: 'store.upgrade_copy_removed',
      copy: `nixie.db.schema-${ctx.toVersion(1)}`,
      why: 'older',
    },
  ]);
});
