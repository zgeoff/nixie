import { expect, test } from 'bun:test';
import { startPlacesHost } from '../test-utils/start-places-host.ts';

test('it offers to mark known the one place that every destination names', async () => {
  const ctx = await startPlacesHost();

  const offers = await ctx.readOffers([
    { kind: 'host', id: 'www.tickets.example' },
    { kind: 'host', id: 'tickets.example' },
  ]);

  expect(offers).toStrictEqual([
    {
      label: 'Mark tickets.example known',
      operation: 'places.mark',
      input: { place: 'tickets.example', onCard: true },
    },
  ]);
});

test.each([
  ['no place', []],
  [
    'two places',
    [
      { kind: 'host', id: 'tickets.example' },
      { kind: 'host', id: 'news.example' },
    ],
  ],
  ['a known place', [{ kind: 'host', id: 'shop.example' }]],
  ['a blocked place', [{ kind: 'host', id: 'cdn.ads.example' }]],
  ['a place of yours', [{ kind: 'address', id: 'robin@home.example' }]],
  ['an address it cannot read', [{ kind: 'address', id: 'Sam <sam@shop.example>' }]],
])('it offers nothing for %s', async (_title, destinations) => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example');
  await ctx.block('ads.example');

  const offers = await ctx.readOffers(destinations);

  expect(offers).toStrictEqual([]);
});
