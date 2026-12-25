import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

test('it connects a provider with a key, which no result shows, and draws with it', async () => {
  const ctx = await startImagesHost({ connect: [] });
  const before = await ctx.assistant('images.profiles', {});

  await ctx.you('images.connect', { provider: 'main', key: '  pear-pear-pear\n' });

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

test.each([
  { problem: 'a short key', input: { provider: 'main', key: 'short' }, kind: 'invalid' },
  {
    problem: 'a key of 2 lines',
    input: { provider: 'main', key: 'one-key\ntwo-key' },
    kind: 'invalid',
  },
  {
    problem: 'an unknown provider',
    input: { provider: 'easel', key: 'easel-key-1' },
    kind: 'refused',
  },
])('it refuses $problem', async (row) => {
  const ctx = await startImagesHost({ connect: [] });
  const refused = await ctx.you('images.connect', row.input);

  expect(refused.kind).toBe(row.kind);
});

test('it keeps the pictures when the last provider is disconnected', async () => {
  const ctx = await startImagesHost({ connect: ['main'] });

  await ctx.draw({ prompt: 'a cove' });

  const first = await ctx.you('images.disconnect', { provider: 'main' });
  const again = await ctx.you('images.disconnect', { provider: 'main' });
  const listed = await ctx.you('images.list', {});

  expect([first, again, listed]).toMatchObject([
    { value: true },
    { value: false },
    { value: { images: [{ prompt: 'a cove' }] } },
  ]);
});
