import { expect, test } from 'bun:test';
import { createOpenKeys } from './create-open-keys';

async function setupTest() {
  const clock = { time: 1_000_000, now: () => clock.time };

  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);

  return { clock, key, keys: createOpenKeys(clock) };
}

test('it gives the key to the call that holds it, across its awaits', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold(
    { entryID: 'entry-1', key: ctx.key, expiresAtMs: null },
    async () => {
      await Promise.resolve();

      return ctx.keys.readKey('entry-1');
    },
  );

  expect(seen).toBe(ctx.key);
});

test('it gives another call nothing while the first call holds the key', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();

  const holding = ctx.keys.hold(
    { entryID: 'entry-1', key: ctx.key, expiresAtMs: null },
    async () => {
      started.resolve(undefined);

      await finish.promise;
    },
  );

  await started.promise;

  const seen = ctx.keys.readKey('entry-1');

  finish.resolve(undefined);

  await holding;

  expect(seen).toBeNull();
});

test('it gives the key of one entry to no read of another entry', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold({ entryID: 'entry-1', key: ctx.key, expiresAtMs: null }, () =>
    Promise.resolve(ctx.keys.readKey('entry-2')),
  );

  expect(seen).toBeNull();
});

test('it lists a key only while its call runs', async () => {
  const ctx = await setupTest();

  const during = await ctx.keys.hold({ entryID: 'entry-1', key: ctx.key, expiresAtMs: null }, () =>
    Promise.resolve(ctx.keys.listOpen().map((open) => open.entryID)),
  );

  expect({ during, after: ctx.keys.listOpen() }).toStrictEqual({ during: ['entry-1'], after: [] });
});

test('it gives a revoked entry no key to its running call and lists none', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold({ entryID: 'entry-1', key: ctx.key, expiresAtMs: null }, () => {
    ctx.keys.revokeEntry('entry-1');

    return Promise.resolve({ key: ctx.keys.readKey('entry-1'), open: ctx.keys.listOpen() });
  });

  expect(seen).toStrictEqual({ key: null, open: [] });
});

test('it gives the running call its key until the deadline', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold(
    { entryID: 'entry-1', key: ctx.key, expiresAtMs: 1_120_000 },
    () => {
      ctx.clock.time = 1_119_999;

      return Promise.resolve(ctx.keys.readKey('entry-1'));
    },
  );

  expect(seen).toBe(ctx.key);
});

test('it gives the running call no key from the deadline on', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold(
    { entryID: 'entry-1', key: ctx.key, expiresAtMs: 1_120_000 },
    () => {
      ctx.clock.time = 1_120_000;

      return Promise.resolve(ctx.keys.readKey('entry-1'));
    },
  );

  expect(seen).toBeNull();
});

test('it still lists a key past its deadline while its call runs', async () => {
  const ctx = await setupTest();

  const listed = await ctx.keys.hold(
    { entryID: 'entry-1', key: ctx.key, expiresAtMs: 1_120_000 },
    () => {
      ctx.clock.time = 1_120_000;

      return Promise.resolve(ctx.keys.listOpen().map((open) => open.entryID));
    },
  );

  expect(listed).toStrictEqual(['entry-1']);
});
