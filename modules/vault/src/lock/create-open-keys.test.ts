import { expect, test } from 'bun:test';
import { createOpenKeys } from './create-open-keys';

async function setupTest() {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);

  return { key, keys: createOpenKeys() };
}

test('it gives the key to the call that holds it, across its awaits', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold('entry-1', ctx.key, async () => {
    await Promise.resolve();

    return ctx.keys.readKey('entry-1');
  });

  expect(seen).toBe(ctx.key);
});

test('it gives another call nothing while the first call holds the key', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();

  const holding = ctx.keys.hold('entry-1', ctx.key, async () => {
    started.resolve(undefined);

    await finish.promise;
  });

  await started.promise;

  const seen = ctx.keys.readKey('entry-1');

  finish.resolve(undefined);

  await holding;

  expect(seen).toBeNull();
});

test('it gives the key of one entry to no read of another entry', async () => {
  const ctx = await setupTest();

  const seen = await ctx.keys.hold('entry-1', ctx.key, () =>
    Promise.resolve(ctx.keys.readKey('entry-2')),
  );

  expect(seen).toBeNull();
});
