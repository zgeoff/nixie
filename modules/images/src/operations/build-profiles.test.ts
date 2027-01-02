import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

test('it connects a provider with a key, which no result shows, and draws with it', async () => {
  const ctx = await startImagesHost({ connect: [] });
  const before = await ctx.assistant('images.profiles', {});

  await ctx.connect('main', '  pear-pear-pear\n');

  const after = await ctx.assistant('images.profiles', {});
  const settings = await ctx.you('images.read-settings', {});

  await ctx.draw({ prompt: 'a cove' });

  expect([before, after]).toMatchObject([
    { value: [{ isConnected: false }, { isConnected: false }] },
    { value: [{ isConnected: true }, { isConnected: false }] },
  ]);

  expect(JSON.stringify([after, settings])).not.toContain('pear-pear-pear');
  expect(ctx.keysSent).toStrictEqual(['Bearer pear-pear-pear']);
});

test('it keeps the pictures when the last provider is disconnected', async () => {
  const ctx = await startImagesHost({ connect: ['main'] });

  await ctx.draw({ prompt: 'a cove' });

  const first = await ctx.disconnect('main');
  const again = await ctx.disconnect('main');
  const listed = await ctx.you('images.list', {});

  expect([first, again, listed]).toMatchObject([
    true,
    false,
    { value: { images: [{ prompt: 'a cove' }] } },
  ]);
});
