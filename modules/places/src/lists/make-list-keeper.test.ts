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
    name: 'its domain in xn-- form',
    entry: 'sam@bücher.example',
    asked: 'sam@xn--bcher-kva.example',
    isKnown: true,
    isBlocked: true,
  },
  {
    name: 'its domain in its own letters',
    entry: 'sam@xn--bcher-kva.example',
    asked: 'sam@bücher.example',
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
    isBlocked: true,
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
])(
  'it throws for the %s %s, which it cannot read, so rules never takes it as clear',
  async (kind, id) => {
    const ctx = await startPlacesHost();

    await expect(ctx.readKept('isBlocked', kind, id)).rejects.toThrowWithMessage(
      Error,
      /can't tell whether the place is on a list$/u,
    );
  },
);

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
