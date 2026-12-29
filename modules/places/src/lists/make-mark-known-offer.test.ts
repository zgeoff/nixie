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
      input: { places: [{ place: 'tickets.example' }] },
    },
  ]);
});

test('it offers to mark every place known that nothing covers yet, such as a form in a frame', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('news.example');

  const offers = await ctx.readOffers([
    { kind: 'host', id: 'shop.example' },
    { kind: 'host', id: 'news.example' },
    { kind: 'host', id: 'pay.example' },
  ]);

  expect(offers).toStrictEqual([
    {
      label: 'Mark shop.example and pay.example known',
      operation: 'places.mark',
      input: { places: [{ place: 'shop.example' }, { place: 'pay.example' }] },
    },
  ]);
});

test.each([
  ['no place', []],
  ['a known place', [{ kind: 'host', id: 'shop.example' }]],
  [
    'a blocked place beside an unknown one',
    [
      { kind: 'host', id: 'tickets.example' },
      { kind: 'host', id: 'cdn.ads.example' },
    ],
  ],
  ['a place of yours', [{ kind: 'address', id: 'robin@home.example' }]],
  [
    'an address it cannot read beside an unknown place',
    [
      { kind: 'host', id: 'tickets.example' },
      { kind: 'address', id: 'Sam <sam@shop.example>' },
    ],
  ],
])('it offers nothing for %s', async (_title, destinations) => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example');
  await ctx.block('ads.example');

  const offers = await ctx.readOffers(destinations);

  expect(offers).toStrictEqual([]);
});
