import { expect, test } from 'bun:test';
import { startPlacesHost } from './start-places-host.ts';

test('it lists each entry in short, and leaves your own places out', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example');
  await ctx.block('ads.example');

  const entries = await ctx.readEntries();

  expect(entries).toStrictEqual(['known shop.example', 'blocked ads.example']);
});

test('it throws when a place it marks is refused', async () => {
  const ctx = await startPlacesHost();

  await expect(ctx.mark('not a place')).toReject();
});
