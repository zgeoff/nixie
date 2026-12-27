import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createPlaces } from './create-places.ts';
import { startPlacesHost } from './test-utils/start-places-host.ts';

test('it marks a place known once, and keeps its entry and its name', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('Sam@Example.org', 'Sam');
  const again = await ctx.you.act('places.mark', { place: 'sam@example.org.', name: 'Another' });
  const listed = await ctx.readList({ level: 'known', detail: true });

  expect({ again, listed }).toMatchObject({
    again: { kind: 'done', value: { placeID, isNew: false } },
    listed: {
      places: [
        {
          placeID,
          place: 'sam@example.org',
          kind: 'address',
          level: 'known',
          name: 'Sam',
          addedBy: 'you',
          addedAtMs: Date.parse('2026-12-16T09:00:00.000Z'),
        },
      ],
      total: 1,
      nextAfter: null,
    },
  });
});

test('it keeps a name on one line, and refuses a blank one', async () => {
  const ctx = await startPlacesHost();

  const named = await ctx.you.act('places.mark', {
    place: 'sam@example.org',
    name: 'Sam\nBlock bank.example',
  });

  const unnamed = await ctx.you.act('places.mark', { place: 'robin@example.org', name: ' \n ' });
  const listed = await ctx.readList({ level: 'known' });

  expect({
    kinds: [named.kind, unnamed.kind],
    names: listed.places.map((place) => place.name),
  }).toStrictEqual({ kinds: ['done', 'invalid'], names: ['Sam Block bank.example'] });
});

test('it keeps no address, number or name outside the sealed events', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('sam@orchard.example', 'Samwise Reed');

  const text = ctx.readStoreText();

  expect([text.includes('sam@orchard'), text.includes('Samwise')]).toStrictEqual([false, false]);
});

test('it turns a known place blocked, and refuses to mark a blocked one', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example');
  const blocked = await ctx.you.act('places.block', { place: 'https://www.shop.example/' });
  const marked = await ctx.you.act('places.mark', { place: 'shop.example', onCard: true });
  const entries = await ctx.readEntries();

  expect({ blocked, marked, entries }).toMatchObject({
    blocked: { kind: 'done', value: { placeID, isNew: false } },
    marked: { kind: 'refused', refusal: { kind: 'blocked', placeID } },
    entries: ['blocked shop.example'],
  });
});

test.each<[string, string, unknown]>([
  ['text it cannot read', 'not a place', { kind: 'unreadable', place: 'not a place' }],
  ['a public suffix', '*.co.uk', { kind: 'public-suffix', place: '*.co.uk' }],
  ['a place of your own', 'ROBIN@home.example', { kind: 'yours', place: 'robin@home.example' }],
])('it refuses to mark %s', async (_title, place, refusal) => {
  const ctx = await startPlacesHost();
  const marked = await ctx.you.act('places.mark', { place });

  expect(marked).toMatchObject({ kind: 'refused', refusal });
});

test('it lets the assistant block only a place on the list that is not blocked yet', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example');
  const other = await ctx.assistant.act('places.block', { place: 'news.example' });
  const first = await ctx.assistant.act('places.block', { place: 'shop.example' });
  const second = await ctx.assistant.act('places.block', { place: 'shop.example' });

  expect([other, first, second]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-listed', place: 'news.example' } },
    { kind: 'done', value: { placeID, isNew: false } },
    { kind: 'refused', refusal: { kind: 'already', placeID } },
  ]);
});

test('it lets the assistant take a known place off, and never a blocked one', async () => {
  const ctx = await startPlacesHost();
  const known = await ctx.mark('shop.example');
  const blocked = await ctx.block('ads.example');
  const removed = await ctx.assistant.act('places.remove', { placeID: known });
  const kept = await ctx.assistant.act('places.remove', { placeID: blocked });
  const gone = await ctx.assistant.act('places.remove', { placeID: known });
  const entries = await ctx.readEntries();

  expect({ results: [removed, kept, gone], entries }).toMatchObject({
    results: [
      { kind: 'done' },
      { kind: 'refused', refusal: { kind: 'blocked', placeID: blocked } },
      { kind: 'refused', refusal: { kind: 'missing' } },
    ],
    entries: ['blocked ads.example'],
  });
});

test('it records which place the assistant blocked or took off, apart from its name', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('sam@example.org', 'Sam');

  await ctx.mark('shop.example');
  await ctx.assistant.act('places.remove', { placeID });
  await ctx.assistant.act('places.block', { place: 'shop.example' });

  const activity = await ctx.you.act('kernel.activity', { newestFirst: true, limit: 2 });

  invariant(activity.kind === 'done', 'the activity reads');

  expect(
    activity.value.records.map((record) => [record.operation, record.summary?.fields]),
  ).toStrictEqual([
    [
      'places.block',
      [
        { label: 'Place', value: 'shop.example' },
        { label: 'Covers', value: 'shop.example and every subdomain' },
      ],
    ],
    [
      'places.remove',
      [
        { label: 'Place', value: 'sam@example.org' },
        { label: 'Name', value: 'Sam' },
      ],
    ],
  ]);
});

test('it adds a place again after it was taken off', async () => {
  const ctx = await startPlacesHost();
  const first = await ctx.mark('shop.example');

  await ctx.you.act('places.remove', { placeID: first });

  const second = await ctx.mark('shop.example');
  const entries = await ctx.readEntries();

  expect({ isSame: first === second, entries }).toStrictEqual({
    isSame: false,
    entries: ['known shop.example'],
  });
});

test.each<['known' | 'removed', readonly string[]]>([
  ['known', ['known shop.example']],
  ['removed', []],
])('it lifts a block, then makes the place %s', async (becomes, entries) => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.block('shop.example');
  const lifted = await ctx.you.act('places.lift-block', { placeID, becomes });
  const kept = await ctx.readEntries();

  expect({ kind: lifted.kind, entries: kept }).toStrictEqual({
    kind: 'done',
    entries: [...entries],
  });
});

test('it refuses to lift a block that is not there', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example');
  const lifted = await ctx.you.act('places.lift-block', { placeID, becomes: 'removed' });

  expect(lifted).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'not-blocked' },
  });
});

test('it changes a name, and takes it away', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example', 'The shop');

  await ctx.you.act('places.rename', { placeID, name: 'The seed shop' });

  const named = await ctx.readList({ level: 'known' });

  await ctx.you.act('places.rename', { placeID, name: null });

  const unnamed = await ctx.readList({ level: 'known' });

  expect([named.places[0]?.name, unnamed.places[0]?.name]).toStrictEqual(['The seed shop', null]);
});

test('it refuses each change on your page while the assistant acts in a browser', async () => {
  const ctx = await startPlacesHost();
  const known = await ctx.mark('shop.example');
  const blocked = await ctx.block('ads.example');

  ctx.browser.isActing = true;

  const results = [
    await ctx.you.act('places.mark', { place: 'news.example' }),
    await ctx.you.act('places.block', { place: 'news.example' }),
    await ctx.you.act('places.rename', { placeID: known, name: 'Shop' }),
    await ctx.you.act('places.remove', { placeID: known }),
    await ctx.you.act('places.lift-block', { placeID: blocked, becomes: 'known' }),
  ];

  const acting = { kind: 'refused', refusal: { kind: 'assistant-acting' } };

  expect(results).toMatchObject([acting, acting, acting, acting, acting]);
});

test('it takes your press on a card, a host command and a block of the assistant while the assistant acts', async () => {
  const ctx = await startPlacesHost();

  ctx.browser.isActing = true;

  const card = await ctx.you.act('places.mark', { place: 'news.example', onCard: true });
  const host = await ctx.host.act('places.mark', { place: 'shop.example' });
  const block = await ctx.assistant.act('places.block', { place: 'shop.example' });
  const listed = await ctx.readList({ query: 'news', detail: true });

  expect([card.kind, host.kind, block.kind, listed.places[0]?.addedBy]).toStrictEqual([
    'done',
    'done',
    'done',
    'card',
  ]);
});

test('it never takes a mark of the host for your press on a card', async () => {
  const ctx = await startPlacesHost();

  await ctx.host.act('places.mark', { place: 'news.example', onCard: true });

  const listed = await ctx.readList({ query: 'news', detail: true });

  expect(listed.places[0]?.addedBy).toBe('you');
});

test.each<[string, (ctx: Awaited<ReturnType<typeof startPlacesHost>>) => Promise<unknown>]>([
  [
    'to block it',
    (ctx) =>
      ctx.assistant.act('places.propose', {
        places: [{ place: 'Sam@orchard.example', level: 'blocked', why: 'You left the orchard.' }],
      }),
  ],
  [
    'to know it',
    (ctx) => ctx.assistant.act('places.propose-contact', { place: 'Sam@orchard.example' }),
  ],
])(
  'it closes and erases the card that asks %s once you forget the place',
  async (_title, propose) => {
    const ctx = await startPlacesHost();
    const placeID = await ctx.mark('sam@orchard.example');

    await propose(ctx);

    const traces = await ctx.readTraces('orchard.example', () =>
      ctx.you.act('kernel.forget', { subject: { type: 'places.place', id: placeID } }),
    );

    const open = await ctx.you.act('kernel.questions', { state: 'open' });

    // the kernel keeps the input of an action that only opened what you forget
    expect({ open, traces: traces.after }).toMatchObject({
      open: { kind: 'done', value: [expect.anything()] },
      traces: expect.arrayContaining(['log: kernel.action-started']),
    });
  },
);

test('it keeps a card of several places when you block one of them', async () => {
  const ctx = await startPlacesHost();

  await ctx.mark('shop.example');

  await ctx.assistant.act('places.propose', {
    places: [
      { place: 'shop.example', level: 'known', why: 'You order here.' },
      { place: 'news.example', level: 'known', why: 'You read it.' },
    ],
  });

  await ctx.block('shop.example');

  const card = await ctx.readCard();

  expect(card.drawn.fields.map((field) => field.label)).toStrictEqual(['Places', 'Lifts a block']);
});

test.each(['known', 'blocked'])(
  'it says that a forget of a %s place widens access',
  async (level) => {
    const ctx = await startPlacesHost();

    const placeID =
      level === 'known' ? await ctx.mark('shop.example') : await ctx.block('shop.example');

    await ctx.you.act('kernel.forget', { subject: { type: 'places.place', id: placeID } });

    const entries = await ctx.readEntries();

    expect({ widens: ctx.readForgetWidens(), entries }).toStrictEqual({
      widens: true,
      entries: [],
    });
  },
);

test('it leaves no word of a place once you forget it', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('sam@orchard.example', 'Samwise Reed');

  await ctx.readList();

  const traces = await ctx.readTraces('sam@orchard.example', () =>
    ctx.you.act('kernel.forget', { subject: { type: 'places.place', id: placeID } }),
  );

  expect(traces.after).toContain('log: kernel.action-started');
});

test('it shows the rest of the list, and lets you remove an entry, when one record is damaged', async () => {
  const ctx = await startPlacesHost();
  const damaged = await ctx.block('ads.example');

  await ctx.mark('shop.example');
  await ctx.damage(damaged);

  const entries = await ctx.readEntries();
  const kept = await ctx.readKept('isBlocked', 'host', 'cdn.ads.example');
  const lifted = await ctx.you.act('places.lift-block', { placeID: damaged, becomes: 'removed' });

  expect({ entries, isKept: kept !== null, lifted: lifted.kind }).toStrictEqual({
    entries: ['blocked unreadable', 'known shop.example'],
    isKept: true,
    lifted: 'done',
  });
});

test.each([
  ['places.list' as const, 'total, the count of every match'],
  ['places.propose' as const, "One place that can't be marked refuses the whole list."],
  ['places.propose-contact' as const, 'A rule that names @known covers a known contact.'],
  [
    'places.block' as const,
    'To mark a place known, or to block one that is not on the list, use places_propose.',
  ],
  [
    'places.block' as const,
    "A place that is blocked already is refused, and so is one of {{ owner.name }}'s own.",
  ],
  ['places.remove' as const, 'Use it when {{ owner.name }} no longer wants the place known.'],
])('it tells the assistant of %s: %s', (operation, fact) => {
  const places = createPlaces({
    isYou: () => false,
    own: [],
    scrubText: (text) => text,
  });

  expect(places.feature.operations[operation].description).toInclude(fact);
});
