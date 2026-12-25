import { expect, test } from 'bun:test';
import { pageIDSchema } from '../pages/page-id-schema.ts';
import { startWebHost } from '../test-utils/start-web-host.ts';
import { readShownAddress } from './read-shown-address.ts';

test('it shows the address of a page that a call names by its ID', async () => {
  const ctx = await startWebHost();

  ctx.writePage('https://tides.test/spring', 'High at 6.');

  await ctx.fetch({ url: 'https://tides.test/spring' });

  const newest = await ctx.readNewestPageID();

  const pageID = pageIDSchema.parse(newest);

  const address = await ctx.read(ctx.web.feature, (tx) =>
    readShownAddress(tx, { pageID, part: 1 }),
  );

  expect(address).toBe('https://tides.test/spring');
});

test('it says so for a page that nixie never had', async () => {
  const ctx = await startWebHost();

  const address = await ctx.read(ctx.web.feature, (tx) =>
    readShownAddress(tx, { pageID: pageIDSchema.parse('page-1'), part: 1 }),
  );

  expect(address).toBe('a page that nixie no longer has');
});

test('it shows an address with no user name and no password', async () => {
  const ctx = await startWebHost();

  const address = await ctx.read(ctx.web.feature, (tx) =>
    readShownAddress(tx, { url: 'https://quay.test:marrow@tides.test/spring' }),
  );

  expect(address).toBe('https://tides.test/spring');
});
