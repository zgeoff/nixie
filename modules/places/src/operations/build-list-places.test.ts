import { expect, test } from 'bun:test';
import { startPlacesHost } from '../test-utils/start-places-host.ts';

test('it lists your own places first, and pages through the entries', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example');

  const second = await ctx.mark('news.example');

  await ctx.mark('post.example');

  const first = await ctx.readList({ limit: 2 });
  const last = await ctx.readList({ limit: 2, after: second });

  expect(
    [first, last].map((page) => [
      page.places.map((place) => place.place),
      page.nextAfter,
      page.total,
    ]),
  ).toStrictEqual([
    [['robin@home.example', 'shop.example', 'news.example'], second, 4],
    [['post.example'], null, 4],
  ]);
});

test('it refuses a page after a place that is gone', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example');

  await ctx.you.act('places.remove', { placeID });

  const listed = await ctx.you.act('places.list', { after: placeID });

  expect(listed).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'unknown-after' },
  });
});

test.each<[string, object, readonly string[]]>([
  ['a level', { level: 'blocked' }, ['blocked example.org']],
  ['a kind', { kind: 'address' }, ['known sam@post.example']],
  ['a part of a place', { query: 'EXAMPLE.ORG' }, ['known *.example.org', 'blocked example.org']],
  ['a name in other capitals', { query: 'samwise' }, ['known sam@post.example']],
  [
    'the most specific entry that covers one place',
    { covers: 'https://docs.example.org/x' },
    ['blocked example.org'],
  ],
  ['what covers a person', { covers: 'SAM@post.example.' }, ['known sam@post.example']],
  ['what covers a place that no entry covers', { covers: 'news.example' }, []],
  ['what covers text that names no place', { covers: 'not a place' }, []],
])('it lists by %s', async (_title, input, expected) => {
  const ctx = await startPlacesHost();

  await ctx.mark('*.example.org');
  await ctx.block('example.org');
  await ctx.mark('sam@post.example', 'Samwise');

  const entries = await ctx.readEntries(input);

  expect(entries).toStrictEqual([...expected]);
});

test.each([
  ['the start', 'marrow'],
  ['the middle', 'BEAN-51'],
  ['the end', 'trellis'],
  ['the whole', 'marrow-bean-51-trellis'],
])('it finds no place by %s of a secret', async (_part, query) => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example', 'Shed marrow-bean-51-trellis');
  await ctx.mark('marrow-bean-51-trellis.example');

  ctx.writeSecret('marrow-bean-51-trellis');

  const bySecret = await ctx.readEntries({ query });
  const byName = await ctx.readEntries({ query: 'shed' });

  expect([bySecret, byName]).toStrictEqual([[], ['known shop.example']]);
});

test('it finds none of your own places by a part of a secret', async () => {
  const ctx = await startPlacesHost();

  ctx.writeSecret('robin@home');

  const bySecret = await ctx.readList({ query: 'robin' });
  const byRest = await ctx.readList({ query: 'example' });

  expect([bySecret.total, byRest.total]).toStrictEqual([0, 1]);
});

test('it finds the one of your own places that covers a place', async () => {
  const ctx = await startPlacesHost();
  const listed = await ctx.readList({ covers: 'ROBIN@home.example' });

  expect(listed.places).toStrictEqual([
    {
      placeID: null,
      place: 'robin@home.example',
      kind: 'address',
      level: 'yours',
      name: null,
      addedAtMs: null,
    },
  ]);
});

test('it says who added each place only when asked for the detail', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example');

  const plain = await ctx.readList({ level: 'known' });
  const detailed = await ctx.readList({ level: 'known', detail: true });

  expect([plain, detailed].map((listed) => listed.places[0]?.addedBy)).toStrictEqual([
    undefined,
    'you',
  ]);
});

test('it says that your page is closed while the assistant acts in a browser, and says it to nobody else', async () => {
  const ctx = await startPlacesHost();
  const open = await ctx.readList();

  ctx.browser.isActing = true;

  const closed = await ctx.readList();
  const seen = await ctx.assistant.act('places.list', {});

  expect([open.isPageClosed, closed.isPageClosed, seen]).toStrictEqual([
    undefined,
    true,
    {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { places: [expect.objectContaining({ level: 'yours' })], total: 1, nextAfter: null },
    },
  ]);
});

test('it finds the blocked entry that covers a place when a more specific one is known', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('cdn.ads.example');
  await ctx.block('ads.example');

  const either = await ctx.readEntries({ covers: 'cdn.ads.example' });
  const blocked = await ctx.readEntries({ covers: 'cdn.ads.example', level: 'blocked' });

  expect({ either, blocked }).toStrictEqual({
    either: ['known cdn.ads.example'],
    blocked: ['blocked ads.example'],
  });
});
