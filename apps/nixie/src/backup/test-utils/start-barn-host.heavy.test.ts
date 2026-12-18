import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { COPY_FILES, restoreStoreCopy, writeStoreCopy } from '@heynixie/store-sqlite';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { endUpgrade, writeUpgradeCopy } from '../write-upgrade-copy.ts';
import { startBarnHost } from './start-barn-host.ts';
import type { BarnPlan } from './start-barn-host.ts';

function setupTest() {
  const takenAtMs = 10_000;
  const dayMs = 86_400_000;
  const folder = mkdtempSync(join(tmpdir(), 'restore-store-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const posted: string[] = [];

  const plan: Pick<BarnPlan, 'retry' | 'post'> & {
    retry: BarnPlan['retry'];
    post: BarnPlan['post'];
  } = {
    retry: { kind: 'never' },
    post: (key: string) => {
      posted.push(key);

      return Promise.resolve('posted');
    },
  };

  const start = async (name: string, atMs: number, more: Partial<BarnPlan> = {}) => {
    const host = await startBarnHost({ path: join(folder, name), atMs, ...plan, ...more });

    onTestFinished(async () => {
      await host.stop();
    });

    return host;
  };

  type Barn = Awaited<ReturnType<typeof start>>;

  return {
    dayMs,
    takenAtMs,
    posted,
    plan,
    start,
    copy: (barn: Barn, name: string, atMs = takenAtMs) =>
      writeStoreCopy(barn.store, {
        folder: join(folder, name),
        copyID: name,
        takenAtMs: atMs,
        apart: KEY_TABLES,
      }),
    restore: (data: string, keys: string) =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, 'restored.db'),
      }),
    dataPath: (name: string) => join(folder, name, COPY_FILES.data),

    // The copy that a start makes before it upgrades the store, and what ends it.
    upgradeCopy: 'nixie.db.before-upgrade',
    copyBeforeUpgrade: (barn: Barn) =>
      writeUpgradeCopy(barn.store, {
        dataPath: join(folder, 'nixie.db'),
        clock: { now: () => takenAtMs, sleep: () => Promise.resolve() },
      }),
    endUpgrade: () => {
      endUpgrade(join(folder, 'nixie.db'));
    },
    note: async (barn: Barn, words: string) => {
      const noted = await barn.capability.act('barn.note', { note: words });

      invariant(noted.kind === 'done', 'the note was kept');

      return noted.value;
    },
    readWords: async (barn: Barn, notes: readonly string[]) => {
      const read = await Promise.all(
        notes.map((note) => barn.capability.act('barn.words', { note })),
      );

      return read.map((result) => (result.kind === 'done' ? result.value : result.kind));
    },

    // A letter waits under a pause when the copy is taken, and the original then posts it.
    copyWithQueued: async () => {
      const original = await start('nixie.db', 1000);

      await original.capability.act('kernel.pause', {});
      await original.capability.act('barn.post', { letter: 'north' });

      await writeStoreCopy(original.store, {
        folder: join(folder, 'copy'),
        copyID: 'copy',
        takenAtMs,
        apart: KEY_TABLES,
      });

      await original.capability.act('kernel.resume', {});

      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });

      await original.stop();
    },
  };
}

test('it starts a restored store held, and asks about a letter that may have gone', async () => {
  const ctx = setupTest();

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', ctx.dayMs);
  const holds = await restored.readHolds();
  const cards = await restored.readCards();

  await restored.capability.act('kernel.resume', {});

  const sends = await restored.readSends();

  expect({ holds, cards, sends, posted: ctx.posted.length }).toStrictEqual({
    holds: ['kernel.paused', 'kernel.restored'],
    cards: ['unknown-send'],
    sends: ['unknown'],
    posted: 1,
  });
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

  await ctx.copy(original, 'copy');

  reply.resolve('posted');

  await original.stop();
  await ctx.restore('copy', 'copy');

  const restored = await ctx.start('restored.db', ctx.dayMs);

  await restored.capability.act('kernel.resume', {});

  const cards = await restored.readCards();

  expect({ cards, posted: ctx.posted.length }).toStrictEqual({
    cards: ['unknown-send'],
    posted: 1,
  });
});

test('it settles a letter that the service says has landed, once resumed', async () => {
  const ctx = setupTest();

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const asked: string[] = [];

  const restored = await ctx.start('restored.db', ctx.dayMs, {
    probe: (key) => {
      asked.push(key);

      return { kind: 'landed', sent: 'posted' };
    },
  });

  const askedWhileHeld = [...asked];

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const sends = await restored.readSends();

    expect(sends).toStrictEqual(['done']);
  });

  const cards = await restored.readCards();

  expect({ askedWhileHeld, asked, cards }).toStrictEqual({
    askedWhileHeld: [],
    asked: ctx.posted,
    cards: [],
  });
});

test.each([
  { name: 'inside its window, under the same key', windowMs: 172_800_000, posts: 2 },
  { name: 'never once its window has passed', windowMs: 1000, posts: 1 },
])('it posts a keyed letter again $name', async (row) => {
  const ctx = setupTest();

  ctx.plan.retry = { kind: 'with-key', windowMs: row.windowMs };

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const held = await ctx.start('restored.db', ctx.dayMs);

  await held.capability.act('kernel.resume', {});
  await held.stop();

  // Past the delay a retry waits.
  const restored = await ctx.start('restored.db', ctx.dayMs + 60_000);

  await waitFor(async () => {
    const sends = await restored.readSends();

    expect(sends).toStrictEqual([row.posts === 2 ? 'done' : 'unknown']);
  });

  expect({ posts: ctx.posted.length, keys: new Set(ctx.posted).size }).toStrictEqual({
    posts: row.posts,
    keys: 1,
  });
});

test('it keeps forgotten what was forgotten after the data was copied', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);
  const noted = await original.capability.act('barn.note', { note: 'the gate code' });

  const note = noted.kind === 'done' ? noted.value : '';

  const kept = await original.capability.act('barn.note', { note: 'buy seed' });

  await ctx.copy(original, 'before');
  await original.capability.act('kernel.forget', { subject: { type: 'barn.note', id: note } });
  await ctx.copy(original, 'after', ctx.takenAtMs + 1);
  await original.stop();
  await ctx.restore('before', 'after');

  const restored = await ctx.start('restored.db', ctx.dayMs);
  const gone = await restored.capability.act('barn.read', { note });

  const left = await restored.capability.act('barn.read', {
    note: kept.kind === 'done' ? kept.value : '',
  });

  expect([gone, left]).toMatchObject([
    { kind: 'done', value: true },
    { kind: 'done', value: false },
  ]);
});

test("it restores the copy of a failed upgrade whole, with the copy's own keys", async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);
  const note = await ctx.note(original, 'buy seed');

  await ctx.copyBeforeUpgrade(original);
  await original.stop();
  await ctx.restore(ctx.upgradeCopy, ctx.upgradeCopy);

  const restored = await ctx.start('restored.db', ctx.dayMs);
  const words = await ctx.readWords(restored, [note]);

  expect(words).toStrictEqual(['buy seed']);
});

test('it keeps what you forget after an upgrade out of the copy made before it, and nothing else', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);
  const code = await ctx.note(original, 'the gate code');
  const seed = await ctx.note(original, 'buy seed');

  await ctx.copyBeforeUpgrade(original);

  ctx.endUpgrade();

  await original.capability.act('kernel.forget', { subject: { type: 'barn.note', id: code } });

  // The keys of the store that runs now come from a copy taken as the restore begins.
  await ctx.copy(original, 'now', ctx.takenAtMs + 1);
  await original.stop();

  const restoring = await ctx.restore(ctx.upgradeCopy, 'now');
  const restored = await ctx.start('restored.db', ctx.dayMs);
  const words = await ctx.readWords(restored, [code, seed]);

  expect({ restoring: restoring.kind, words }).toStrictEqual({
    restoring: 'joined',
    words: ['(erased)', 'buy seed'],
  });
});

test('it refuses keys older than the data, which would bring back what was forgotten', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await ctx.copy(original, 'before');
  await ctx.copy(original, 'after', ctx.takenAtMs + 1);

  const restored = await ctx.restore('after', 'before');

  expect(restored).toStrictEqual({ kind: 'refused', reason: 'apart-older' });
});

test('it leaves no key in the data file', async () => {
  const ctx = setupTest();

  const original = await ctx.start('nixie.db', 1000);

  await original.capability.act('barn.note', { note: 'the gate code' });
  await ctx.copy(original, 'copy');

  const keys = await original.readWrappedKeys();

  const data = readFileSync(ctx.dataPath('copy'));

  expect(keys.length).toBeGreaterThan(0);
  expect(keys.filter((key) => data.includes(key))).toStrictEqual([]);
});

test('it asks once when the first start was cut before it finished', async () => {
  const ctx = setupTest();

  await ctx.copyWithQueued();
  await ctx.restore('copy', 'copy');

  const cut = ctx.start('restored.db', ctx.dayMs, {
    wrap: (store) => ({
      ...store,
      removeCopyMark: () => Promise.reject(new Error('the power went')),
    }),
  });

  await expect(cut).toReject();

  const restored = await ctx.start('restored.db', ctx.dayMs);
  const cards = await restored.readCards();

  expect(cards).toStrictEqual(['unknown-send']);
});
