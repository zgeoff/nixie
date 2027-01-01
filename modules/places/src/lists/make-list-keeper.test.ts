import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startPlacesHost } from '../test-utils/start-places-host.ts';

interface AddressCase {
  readonly name: string;
  readonly entry: string;
  readonly asked: string;
  readonly isKnown: boolean;
  readonly isBlocked: boolean;
}

test.each<AddressCase>([
  {
    name: 'the address itself',
    entry: 'sam@bücher.example',
    asked: 'sam@bücher.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'the address in capitals',
    entry: 'sam@bücher.example',
    asked: 'SAM@BÜCHER.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'a dot at its end',
    entry: 'sam@shop.example',
    asked: 'sam@shop.example.',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'a plus part',
    entry: 'sam@shop.example',
    asked: 'sam+news@shop.example',
    isKnown: false,
    isBlocked: false,
  },
  {
    name: 'the plain form of a plus address',
    entry: 'sam+news@shop.example',
    asked: 'sam@shop.example',
    isKnown: false,
    isBlocked: false,
  },
  {
    name: 'another person there',
    entry: 'sam@shop.example',
    asked: 'robin@shop.example',
    isKnown: false,
    isBlocked: false,
  },
  {
    name: 'anyone at a mail domain',
    entry: '@shop.example',
    asked: 'robin@shop.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'anyone at a subdomain of it',
    entry: '@shop.example',
    asked: 'robin@post.shop.example',
    isKnown: false,
    isBlocked: false,
  },
  {
    name: 'anyone under a wide mail domain',
    entry: '@*.shop.example',
    asked: 'robin@post.shop.example',
    isKnown: true,
    isBlocked: true,
  },
])('it answers for $name', async (row) => {
  const known = await startPlacesHost();
  const blocked = await startPlacesHost();

  await known.mark(row.entry);
  await blocked.block(row.entry);

  const answers = [
    await known.readKept('isKnown', 'address', row.asked),
    await blocked.readKept('isBlocked', 'address', row.asked),
  ];

  expect(answers.map((answer) => answer !== null)).toStrictEqual([row.isKnown, row.isBlocked]);
});

interface PlaceCase {
  readonly name: string;
  readonly entry: string;
  readonly kind: string;
  readonly id: string;
  readonly isKnown: boolean;
  readonly isBlocked: boolean;
}

test.each<PlaceCase>([
  {
    name: 'the site',
    entry: 'shop.example',
    kind: 'host',
    id: 'shop.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'its www',
    entry: 'shop.example',
    kind: 'host',
    id: 'www.shop.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'a subdomain',
    entry: 'shop.example',
    kind: 'host',
    id: 'cdn.shop.example',
    isKnown: false,
    isBlocked: true,
  },
  {
    name: 'a subdomain of a wide entry',
    entry: '*.shop.example',
    kind: 'host',
    id: 'cdn.shop.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'the site of a wide entry',
    entry: '*.shop.example',
    kind: 'host',
    id: 'shop.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'a name that ends alike',
    entry: 'shop.example',
    kind: 'host',
    id: 'badshop.example',
    isKnown: false,
    isBlocked: false,
  },
  {
    name: 'the site in another kind',
    entry: 'shop.example',
    kind: 'repository-host',
    id: 'shop.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'a kind that no list reads',
    entry: 'shop.example',
    kind: 'sandbox',
    id: 'shop.example',
    isKnown: false,
    isBlocked: false,
  },
  {
    name: 'a number with spaces',
    entry: '+447700900123',
    kind: 'phone-number',
    id: '+44 7700 900123',
    isKnown: true,
    isBlocked: true,
  },
])('it answers for $name', async (row) => {
  const known = await startPlacesHost();
  const blocked = await startPlacesHost();

  await known.mark(row.entry);
  await blocked.block(row.entry);

  const answers = [
    await known.readKept('isKnown', row.kind, row.id),
    await blocked.readKept('isBlocked', row.kind, row.id),
  ];

  expect(answers.map((answer) => answer !== null)).toStrictEqual([row.isKnown, row.isBlocked]);
});

test.each([
  ['address', 'Sam <sam@shop.example>'],
  ['address', 'sam@shop.example, robin@evil.test'],
  ['phone-number', '0420 000 000'],
  ['host', 'shop.example/cart'],
])('it finds the %s %s on neither list, because it names no one place', async (kind, id) => {
  const ctx = await startPlacesHost();

  await ctx.mark('sam@shop.example');
  await ctx.block('shop.example');

  const answers = [
    await ctx.readKept('isKnown', kind, id),
    await ctx.readKept('isBlocked', kind, id),
  ];

  expect(answers).toStrictEqual([null, null]);
});

test('it answers for a blocked public suffix alone, and for no site under it', async () => {
  const ctx = await startPlacesHost();

  await ctx.block('github.io');

  const answers = [
    await ctx.readKept('isBlocked', 'host', 'github.io'),
    await ctx.readKept('isBlocked', 'host', 'robin.github.io'),
  ];

  expect(answers.map((answer) => answer !== null)).toStrictEqual([true, false]);
});

test.each([
  ['an address blocked with capitals', 'INK@PRINT.example', 'ink@print.example'],
  [
    'an address blocked with a trailing dot and spaces',
    ' ink@print.example. ',
    'ink@print.example',
  ],
  ['a domain blocked in its own letters', '@BÜCHER.example', 'ink@xn--bcher-kva.example'],
  ['a domain blocked in the xn-- form', '@xn--bcher-kva.example', 'ink@bücher.example'],
  [
    'an address reached in the uppercase xn-- form',
    'ink@bücher.example',
    'Ink@XN--BCHER-KVA.example',
  ],
] as const)('it finds %s on the blocked list', async (_name, entry, reached) => {
  const ctx = await startPlacesHost();

  await ctx.block(entry);

  const block = await ctx.readKept('isBlocked', 'address', reached);

  expect(block).toStrictEqual({ sinceSeq: expect.any(Number) });
});

test.each([
  ['capitals', 'press.example', 'PRESS.EXAMPLE'],
  ['a final dot', 'press.example', 'press.example.'],
  ['the xn-- form', 'bücher.example', 'xn--bcher-kva.example'],
  ['the domain in its own letters', 'xn--bcher-kva.example', 'bücher.example'],
] as const)('it finds a blocked host written with %s', async (_name, entry, reached) => {
  const ctx = await startPlacesHost();

  await ctx.block(entry);

  const block = await ctx.readKept('isBlocked', 'host', reached);

  expect(block).toStrictEqual({ sinceSeq: expect.any(Number) });
});

test('it answers with the newest event that set the level', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example');
  const marked = await ctx.readKept('isKnown', 'host', 'shop.example');

  await ctx.you.act('places.rename', { placeID, name: 'Shop' });

  const renamed = await ctx.readKept('isKnown', 'host', 'shop.example');

  await ctx.block('shop.example');

  const blocked = await ctx.readKept('isBlocked', 'host', 'shop.example');

  invariant(marked !== null && blocked !== null, 'each list holds the place');

  expect([renamed, blocked.sinceSeq > marked.sinceSeq]).toStrictEqual([marked, true]);
});
