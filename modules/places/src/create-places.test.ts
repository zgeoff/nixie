import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createPlaces } from './create-places.ts';
import { startPlacesHost } from './test-utils/start-places-host.ts';

test('it marks a place known once, and keeps its entry and its name', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('Sam@Example.org', 'Sam');

  const again = await ctx.you.act('places.mark', {
    places: [{ place: 'sam@example.org.', name: 'Another' }],
  });

  const listed = await ctx.readList({ level: 'known', detail: true });

  expect({ again, listed }).toMatchObject({
    again: { kind: 'done', value: { marked: [{ placeID, isNew: false }] } },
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
    places: [{ place: 'sam@example.org', name: 'Sam\nBlock bank.example' }],
  });

  const unnamed = await ctx.you.act('places.mark', {
    places: [{ place: 'robin@example.org', name: ' \n ' }],
  });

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
  const marked = await ctx.you.act('places.mark', { places: [{ place: 'shop.example' }] });
  const entries = await ctx.readEntries();

  expect({ blocked, marked, entries }).toMatchObject({
    blocked: { kind: 'done', value: { placeID, isNew: false } },
    marked: {
      kind: 'refused',
      refusal: { kind: 'refused-places', places: [{ kind: 'blocked', placeID }] },
    },
    entries: ['blocked shop.example'],
  });
});

test.each<[string, string, unknown]>([
  ['text it cannot read', 'not a place', { kind: 'unreadable', place: 'not a place' }],
  ['a public suffix', '*.co.uk', { kind: 'public-suffix', place: '*.co.uk' }],
])('it refuses to mark %s', async (_title, place, refusal) => {
  const ctx = await startPlacesHost();
  const marked = await ctx.you.act('places.mark', { places: [{ place }] });

  expect(marked).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'refused-places', places: [refusal] },
  });
});

test('it refuses the whole list for one place it cannot mark, and names each bad place', async () => {
  const ctx = await startPlacesHost();

  await ctx.block('ads.example');

  const marked = await ctx.assistant.act('places.mark', {
    places: [
      { place: 'shop.example' },
      { place: 'Sam <sam@shop.example>' },
      { place: '*.co.uk' },
      { place: 'ads.example' },
      { place: 'https://www.shop.example' },
    ],
  });

  const questions = await ctx.you.act('kernel.questions', { state: 'open' });

  expect({ marked, questions }).toMatchObject({
    marked: {
      kind: 'refused',
      refusal: {
        kind: 'refused-places',
        places: [
          { kind: 'unreadable', place: 'Sam <sam@shop.example>' },
          { kind: 'public-suffix', place: '*.co.uk' },
          { kind: 'blocked', place: 'ads.example' },
          { kind: 'twice', place: 'shop.example' },
        ],
      },
    },
    questions: { kind: 'done', value: [] },
  });
});

test('it asks for the assistant on one card, and marks each place on a yes', async () => {
  const ctx = await startPlacesHost();

  const asked = await ctx.propose([
    { place: 'Sam@Garden.example', why: 'You write to Sam.' },
    { place: 'shop.example' },
    { place: 'robin@home.example' },
  ]);

  const card = await ctx.readCard();

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const listed = await ctx.readList({ level: 'known', detail: true });

  expect({ asked: asked.kind, drawn: card.drawn, answered: answered.kind }).toMatchObject({
    asked: 'asked',
    drawn: {
      sentence: 'Mark 3 places known',
      fields: [
        {
          label: 'Places',
          value:
            'Know sam@garden.example: You write to Sam.\nKnow shop.example\nKnow robin@home.example',
          edit: { path: ['places'], kind: 'list' },
        },
      ],
    },
    answered: 'done',
  });

  expect(listed.places.map((place) => [place.place, place.addedBy])).toStrictEqual([
    ['sam@garden.example', 'proposal'],
    ['shop.example', 'proposal'],
  ]);
});

test('it marks only the places you left on the card', async () => {
  const ctx = await startPlacesHost();

  await ctx.propose([{ place: 'shop.example' }, { place: 'pay.example' }]);

  const card = await ctx.readCard();

  await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
    edits: [{ path: ['places'], value: [{ place: 'pay.example' }] }],
  });

  const entries = await ctx.readEntries();

  expect(entries).toStrictEqual(['known pay.example']);
});

test('it draws the card again when you block one of its places while it waits', async () => {
  const ctx = await startPlacesHost();

  await ctx.propose([{ place: 'shop.example' }]);

  const card = await ctx.readCard();

  await ctx.block('shop.example');

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const entries = await ctx.readEntries();

  expect({ answered, entries }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'stale' } },
    entries: ['blocked shop.example'],
  });
});

test('it lets the assistant block any place, on the list or not, and again', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('shop.example');
  const other = await ctx.assistant.act('places.block', { place: 'news.example' });
  const first = await ctx.assistant.act('places.block', { place: 'shop.example' });
  const second = await ctx.assistant.act('places.block', { place: 'shop.example' });
  const listed = await ctx.readList({ query: 'news', detail: true });

  expect([other, first, second]).toMatchObject([
    { kind: 'done', value: { isNew: true } },
    { kind: 'done', value: { placeID, isNew: false } },
    { kind: 'done', value: { placeID, isNew: false } },
  ]);

  expect(listed.places[0]?.addedBy).toBe('proposal');
});

test('it refuses to block a place of your own', async () => {
  const ctx = await startPlacesHost();
  const blocked = await ctx.assistant.act('places.block', { place: 'ROBIN@home.example' });

  expect(blocked).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'yours', place: 'robin@home.example' },
  });
});

test('it asks before the assistant lifts a block, and lifts it on a yes', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.block('ads.example');
  const asked = await ctx.assistant.act('places.lift-block', { placeID, becomes: 'removed' });
  const card = await ctx.readCard();

  await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const entries = await ctx.readEntries();

  expect({ asked: asked.kind, entries }).toStrictEqual({ asked: 'asked', entries: [] });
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

test('it keeps the card that marks a place open after you forget the place', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('sam@orchard.example');

  await ctx.propose([{ place: 'Sam@orchard.example' }]);

  const traces = await ctx.readTraces('orchard.example', () =>
    ctx.you.act('kernel.forget', { subject: { type: 'places.place', id: placeID } }),
  );

  const open = await ctx.you.act('kernel.questions', { state: 'open' });

  expect(traces.before).toContain('log: places.added');
  expect(traces.after).not.toContain('log: places.added');

  expect({ open, traces: traces.after }).toMatchObject({
    open: { kind: 'done', value: [expect.anything()] },
    traces: expect.arrayContaining(['log: kernel.action-started']),
  });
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

test('it forgets a place and keeps the action record', async () => {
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
  ['places.mark' as const, 'refuses the whole call and names it'],
  ['places.block' as const, 'Blocks any place, on the list or not'],
  ['places.lift-block' as const, 'Find its ID with places_list.'],
  ['places.remove' as const, 'Use it when {{ owner.name }} no longer wants the place known.'],
])('it tells the assistant of %s: %s', (operation, fact) => {
  const places = createPlaces({
    isAssistant: () => true,
    own: [],
    scrubText: (text) => text,
  });

  expect(places.feature.operations[operation].description).toInclude(fact);
});
