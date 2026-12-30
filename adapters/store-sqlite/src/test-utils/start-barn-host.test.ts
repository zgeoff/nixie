import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { SendRefusedError, defineFeature } from '@heynixie/kernel';
import type { Service } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES, writeStoreCopy } from '../write-store-copy.ts';
import { openInlineStore } from './open-inline-store.ts';
import { readTableRows } from './read-table-rows.ts';
import { startBarnHost } from './start-barn-host.ts';
import type { BarnPlan } from './start-barn-host.ts';
import { throwHookFailure } from './throw-hook-failure.ts';

type Barn = Awaited<ReturnType<typeof startBarnHost>>;

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'restore-store-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const posted: string[] = [];

  const plan: { retry: BarnPlan['retry']; post: BarnPlan['post'] } = {
    retry: { kind: 'never' },
    post: (key) => {
      posted.push(key);

      return Promise.resolve('posted');
    },
  };

  const start = async (name: string, atMs: number, more: Partial<BarnPlan> = {}) => {
    const barn = await startBarnHost({ path: join(folder, name), atMs, ...plan, ...more });

    onTestFinished(async () => {
      await barn.stop();
    });

    return barn;
  };

  // How many migrations nixie.db has run.
  const readRan = async () => {
    const opened = await openInlineStore(join(folder, 'nixie.db'), { log: throwHookFailure });
    const ledger = await opened.readMigrations([]);

    await opened.close();

    return ledger.ran;
  };

  const copy = (barn: Barn, name: string, takenAtMs: number) =>
    writeStoreCopy(barn.store, {
      folder: join(folder, name),
      copyID: name,
      takenAtMs,
      apart: KEY_TABLES,
      seqFrom: LOG_SEQ,
      lineID: crypto.randomUUID(),
    });

  const readShedTables = () =>
    readTableRows(join(folder, 'nixie.db'), 'sqlite_master')
      .map((row) => row['name'])
      .filter((name) => name === 'barn_shed_0');

  return {
    posted,
    plan,
    start,
    copy,
    readRan,
    readShedTables,

    // Upgrades nixie.db in a process that is killed inside a migration, and gives the signal that
    // ended it.
    killUpgrade: async () => {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, 'run-killed-upgrade-child.ts'),
          join(folder, 'nixie.db'),
        ],
        { stdout: 'inherit', stderr: 'inherit' },
      );

      await child.exited;

      return child.signalCode;
    },
    restore: (data: string, keys: string) =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, 'restored.db'),
        lineID: crypto.randomUUID(),
      }),
    readDataFile: (name: string) => readFileSync(join(folder, name, COPY_FILES.data)),

    // A letter waits under a pause when the copy is taken, and the original posts it after.
    copyWithQueued: async () => {
      const original = await start('nixie.db', 1000);

      await original.capability.act('kernel.pause', {});
      await original.capability.act('barn.post', { letter: 'north' });

      await copy(original, 'copy', 10_000);

      await original.capability.act('kernel.resume', {});

      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });

      await original.stop();
    },
  };
}

test('it starts a restored store held, and asks about a letter that may have gone once resumed', async () => {
  const ctx = setupTest();

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', 86_400_000);
  const holds = await restored.readHolds();
  const heldQuestions = await restored.readQuestions();

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const questions = await restored.readQuestions();

    expect(questions).toStrictEqual(['unknown-send']);
  });

  const sends = await restored.readSends();
  const resumedHolds = await restored.readHolds();

  expect({ holds, heldQuestions, resumedHolds, sends, posted: ctx.posted.length }).toStrictEqual({
    holds: ['kernel.paused', 'kernel.restored'],
    heldQuestions: [],
    resumedHolds: [],
    sends: ['unknown'],
    posted: 1,
  });
});

test('#readHolds gives a feature the restored hold in a store started from a copy', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await ctx.copy(original, 'copy', 10_000);
  await original.stop();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', 86_400_000);
  const holds = await restored.readFeatureHolds();

  expect(holds).toStrictEqual(['restored']);
});

test('#readHolds gives a feature no hold in a fresh store', async () => {
  const ctx = setupTest();

  const fresh = await ctx.start('nixie.db', 1000);
  const holds = await fresh.readFeatureHolds();

  expect(holds).toStrictEqual([]);
});

test('it asks about a letter that was on its way when the copy was taken', async () => {
  const ctx = setupTest();
  const reply = Promise.withResolvers<string>();

  ctx.plan.post = (key) => {
    ctx.posted.push(key);

    return reply.promise;
  };

  const original = await ctx.start('nixie.db', 1000);

  await original.capability.act('barn.post', { letter: 'north' });

  await waitFor(() => {
    expect(ctx.posted).toHaveLength(1);
  });

  await ctx.copy(original, 'copy', 10_000);

  reply.resolve('posted');

  await original.stop();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', 86_400_000);

  await restored.capability.act('kernel.resume', {});

  const questions = await restored.readQuestions();

  expect({ questions, posted: ctx.posted.length }).toStrictEqual({
    questions: ['unknown-send'],
    posted: 1,
  });
});

test('it settles a letter that the service says has landed, once resumed', async () => {
  const ctx = setupTest();

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const asked: string[] = [];

  const probe = (key: string) => {
    asked.push(key);

    return { kind: 'landed', sent: 'posted' } as const;
  };

  const held = await ctx.start('restored.db', 86_400_000, { probe });

  await held.stop();

  // The probe waits as long as the service may take to show what the original sent last.
  const restored = await ctx.start('restored.db', 86_460_000, { probe });

  const askedWhileHeld = [...asked];

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const sends = await restored.readSends();

    expect(sends).toStrictEqual(['done']);
  });

  const questions = await restored.readQuestions();

  expect({ askedWhileHeld, asked, questions }).toStrictEqual({
    askedWhileHeld: [],
    asked: ctx.posted,
    questions: [],
  });
});

test('it fails a letter the service refused on every try, asks nothing, and a copy restores it failed', async () => {
  const ctx = setupTest();

  ctx.plan.post = (key) => {
    ctx.posted.push(key);

    return Promise.reject(
      new SendRefusedError('the post office is shut', { changed: 'nothing', canClear: true }),
    );
  };

  const first = await ctx.start('nixie.db', 1000);

  await first.capability.act('barn.post', { letter: 'north' });

  // Each start comes just past the retry the last refusal set, until the fifth refusal fails it.
  let original = first;

  for (const [index, atMs] of [32_000, 153_000, 634_000, 2_435_000].entries()) {
    await waitFor(() => {
      expect(ctx.posted).toHaveLength(index + 1);
    });

    await original.stop();

    original = await ctx.start('nixie.db', atMs);
  }

  await waitFor(async () => {
    const sends = await original.readSends();

    expect(sends).toStrictEqual(['failed']);
  });

  await ctx.copy(original, 'copy', 2_500_000);
  await original.stop();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', 86_400_000);
  const questions = await restored.readQuestions();
  const sends = await restored.readSends();

  expect({ questions, sends, posted: ctx.posted.length }).toStrictEqual({
    questions: [],
    sends: ['failed'],
    posted: 5,
  });
});

test('it never posts a keyed letter again after a restore, inside its window too, and asks', async () => {
  const ctx = setupTest();

  ctx.plan.retry = { kind: 'with-key', windowMs: 172_800_000 };

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', 86_400_000);

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const questions = await restored.readQuestions();

    expect(questions).toStrictEqual(['unknown-send']);
  });

  const sends = await restored.readSends();

  expect({ sends, posted: ctx.posted.length }).toStrictEqual({ sends: ['unknown'], posted: 1 });
});

test('it refuses a store whose projection a newer release rebuilt, and changes nothing', async () => {
  const ctx = setupTest();

  const newer = await ctx.start('nixie.db', 1000, { notes: { version: 10, isReadable: true } });

  await newer.stop();

  const refused = ctx.start('nixie.db', 2000, {
    notes: { version: 9, isReadable: true },
  });

  await expect(refused).rejects.toThrow(
    'a newer release wrote this store: it holds version 10 of barn.notes, and this release has version 9',
  );
});

test('it asks once when the first start was cut before it finished', async () => {
  const ctx = setupTest();

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const cut = ctx.start('restored.db', 86_400_000, {
    wrap: (store) => ({
      ...store,
      removeCopyMark: () => Promise.reject(new Error('the power went')),
    }),
  });

  await expect(cut).toReject();

  const restored = await ctx.start('restored.db', 86_400_000);

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const questions = await restored.readQuestions();

    expect(questions).toStrictEqual(['unknown-send']);
  });
});

test('it tells each service of a restored copy while nixie is held, and again when that start was cut', async () => {
  const ctx = setupTest();
  const heard: unknown[] = [];

  const createScout = (): Service => {
    const kit = defineFeature<object>()({ name: 'scout', subjects: {}, migrations: [] });

    return {
      key: 'scout',
      owner: kit.feature({ operations: {} }),
      start: (_uses, context) => ({
        onRestored: async () => {
          const holds = await context.read((tx) => tx.readHolds());

          heard.push(...holds.map((hold) => hold.reason));
        },
      }),
    };
  };

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const cut = ctx.start('restored.db', 86_400_000, {
    services: [createScout()],
    wrap: (store) => ({
      ...store,
      removeCopyMark: () => Promise.reject(new Error('the power went')),
    }),
  });

  await expect(cut).toReject();

  const restored = await ctx.start('restored.db', 86_400_000, { services: [createScout()] });

  await restored.stop();
  await ctx.start('restored.db', 86_400_000, { services: [createScout()] });

  // The copy was taken while nixie was paused.
  const held = [{ kind: 'paused' }, { kind: 'restored', copyID: 'copy', takenAtMs: 10_000 }];

  expect(heard).toStrictEqual([...held, ...held]);
});

test('it leaves the store as it was when an upgrade is killed inside a migration', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await original.stop();

  const before = await ctx.readRan();
  const signal = await ctx.killUpgrade();

  expect({ signal, ran: await ctx.readRan(), sheds: ctx.readShedTables() }).toStrictEqual({
    signal: 'SIGKILL',
    ran: before,
    sheds: [],
  });
});

test('it keeps the migrations of an upgrade whose start then fails to rebuild a projection, and the release before refuses the store', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await original.capability.act('barn.note', { note: 'buy seed' });
  await original.stop();

  const before = await ctx.readRan();

  const failed = ctx.start('nixie.db', 2000, {
    sheds: 1,
    notes: { version: 2, isReadable: false },
  });

  await expect(failed).rejects.toThrow('barn.noted has no usable words');

  expect((await ctx.readRan()) - before).toBe(1);

  await expect(ctx.start('nixie.db', 3000)).rejects.toThrow('newer-store');
});
