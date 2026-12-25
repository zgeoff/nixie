import { expect, test } from 'bun:test';
import { buildMockV1PlaceRow } from '../test-utils/build-mock-v1-place-row.ts';
import { buildMockV1PlaceSource } from '../test-utils/build-mock-v1-place-source.ts';
import { collectPlacePlan } from './collect-place-plan.ts';

test('it brings in a known site with its IDs, name, time and records', () => {
  const plan = collectPlacePlan(
    buildMockV1PlaceSource([buildMockV1PlaceRow({ name: 'The shop' })]),
  );

  expect(plan).toStrictEqual({
    places: [
      {
        text: 'shop.example',
        kind: 'site',
        level: 'known',
        name: 'The shop',
        addedBy: 'you',
        atMs: 6000,
        entry: { placeID: 'p-1', shortID: 'aa1' },
        sequences: [6, 8],
      },
    ],
    historyPayloads: new Map(),
    hasOldBlocks: false,
    refusals: [],
    excluded: [],
  });
});

test.each([
  {
    case: 'a site and its subdomains',
    row: { hasSubdomains: true },
    expected: { text: '*.shop.example', kind: 'site' },
  },
  {
    case: 'a mail domain',
    row: { kind: 'mail_domain' },
    expected: { text: '@shop.example', kind: 'mail-domain' },
  },
  {
    case: 'a mail domain and its subdomains',
    row: { kind: 'mail_domain', hasSubdomains: true },
    expected: { text: '@*.shop.example', kind: 'mail-domain' },
  },
  {
    case: 'an address',
    row: { kind: 'address', domain: null },
    words: { key: { kind: 'address', address: 'sam@shop.example' }, name: 'Sam' },
    expected: { text: 'sam@shop.example', kind: 'address', name: 'Sam' },
  },
  {
    case: 'a phone number',
    row: { kind: 'phone', domain: null },
    words: { key: { kind: 'phone', e164: '+447700900123' }, name: null },
    expected: { text: '+447700900123', kind: 'number' },
  },
  {
    case: 'a contact at an address',
    row: { origin: 'contact', kind: 'contact', domain: null },
    words: { destination: 'Sam@Shop.example', name: 'Sam' },
    expected: { text: 'sam@shop.example', kind: 'address', name: 'Sam' },
  },
  {
    case: 'a contact at a number',
    row: { origin: 'contact', kind: 'contact', domain: null },
    words: { destination: '+44 7700 900123', name: null },
    expected: { text: '+447700900123', kind: 'number' },
  },
  { case: 'an older read level', row: { trust: 'read' }, expected: { level: 'known' } },
  { case: 'an older act level', row: { trust: 'act' }, expected: { level: 'known' } },
  { case: 'the seed file', row: { addedBy: 'seed' }, expected: { addedBy: 'you' } },
  { case: 'a card', row: { addedBy: 'card' }, expected: { addedBy: 'card' } },
  { case: 'a proposal', row: { addedBy: 'proposal' }, expected: { addedBy: 'proposal' } },
  { case: 'a name of two lines', row: { name: 'The\nshop' }, expected: { name: 'The shop' } },
] as const)('it brings in $case as v2 keeps it', (entry) => {
  const words = 'words' in entry ? { 6: entry.words } : {};

  const plan = collectPlacePlan(
    buildMockV1PlaceSource([buildMockV1PlaceRow(entry.row)], [], words),
  );

  expect(plan).toMatchObject({ places: [entry.expected], refusals: [], excluded: [] });
});

test.each([
  { case: 'the newest name', newest: { name: 'Sam B' }, expected: 'Sam B' },
  { case: 'no name once you cleared it', newest: { name: null }, expected: null },
  { case: 'the first name when the newest is gone', newest: undefined, expected: 'Sam' },
])('it gives an address $case', (entry) => {
  const row = buildMockV1PlaceRow({ kind: 'address', domain: null, nameSequence: 8 });

  const plan = collectPlacePlan(
    buildMockV1PlaceSource([row], [], {
      6: { key: { kind: 'address', address: 'sam@shop.example' }, name: 'Sam' },
      ...(entry.newest === undefined ? {} : { 8: entry.newest }),
    }),
  );

  expect(plan.places.map((place) => place.name)).toStrictEqual([entry.expected]);
});

test.each([
  { case: 'an entry you removed', row: { isRemoved: true }, reason: 'you removed' },
  { case: 'an entry with no mark', row: { trust: 'blocked' }, reason: 'neither marked known' },
  { case: 'one of your own places', row: { trust: 'self' }, reason: 'your own places' },
  {
    case: 'a chat handle',
    row: { kind: 'handle', domain: null },
    words: { key: { kind: 'handle', channel: 'chat', id: '12345' }, name: null },
    reason: 'chat handle',
  },
  {
    case: 'an address you forgot',
    row: { kind: 'address', domain: null },
    reason: 'no longer holds',
  },
  {
    case: 'a contact that is a site',
    row: { origin: 'contact', kind: 'contact', domain: null },
    words: { destination: 'shop.example', name: null },
    reason: "can't read",
  },
  {
    case: 'a contact in a form of its own',
    row: { origin: 'contact', kind: 'contact', domain: null },
    words: { destination: 'the garden shed', name: null },
    reason: "can't read",
  },
] as const)('it leaves out $case, and counts it with a reason', (entry) => {
  const words = 'words' in entry ? { 6: entry.words } : {};

  const plan = collectPlacePlan(
    buildMockV1PlaceSource([buildMockV1PlaceRow(entry.row)], [], words),
  );

  expect({
    ...plan,
    excluded: plan.excluded.filter((one) => one.table === 'places'),
  }).toMatchObject({
    places: [],
    refusals: [],
    excluded: [{ table: 'places', rows: 1, reason: expect.stringContaining(entry.reason) }],
  });
});

test.each([
  { case: 'known', trust: 'known' },
  { case: 'one with no mark', trust: 'blocked' },
  { case: 'one of your own', trust: 'self' },
] as const)('it blocks an entry that a rule names, though v1 also held it as $case', (entry) => {
  const plan = collectPlacePlan(
    buildMockV1PlaceSource([buildMockV1PlaceRow({ trust: entry.trust })], ['shop.example']),
  );

  expect(plan).toMatchObject({
    places: [{ level: 'blocked', entry: { shortID: 'aa1' }, atMs: 6000 }],
    excluded: [],
  });
});

test('it blocks a place that only a rule names, from the time of the change in force', () => {
  expect(collectPlacePlan(buildMockV1PlaceSource([], ['*@*.shop.example'])).places).toStrictEqual([
    {
      text: '@*.shop.example',
      kind: 'mail-domain',
      level: 'blocked',
      name: null,
      addedBy: 'you',
      atMs: 9000,
      entry: null,
      sequences: [],
    },
  ]);
});

test('it keeps the block of a place you removed from the directory, with the records that name it', () => {
  const plan = collectPlacePlan(
    buildMockV1PlaceSource([buildMockV1PlaceRow({ isRemoved: true })], ['shop.example']),
  );

  expect(plan).toMatchObject({
    places: [{ level: 'blocked', entry: null, sequences: [6, 8] }],
    excluded: [{ table: 'places', rows: 1 }],
  });
});

test('it still blocks a public suffix, so no block is lost', () => {
  expect(collectPlacePlan(buildMockV1PlaceSource([], ['co.uk'])).places).toMatchObject([
    { text: 'co.uk', level: 'blocked' },
  ]);
});

test.each([
  { case: 'a dot at its end', one: 'www.co.uk', other: 'www.co.uk.', text: 'www.co.uk' },
  { case: 'capitals', one: 'Shop.example', other: 'shop.example', text: 'shop.example' },
  { case: 'a www label', one: 'www.shop.example', other: 'shop.example', text: 'shop.example' },
  {
    case: 'letters of its own',
    one: 'bücher.example',
    other: 'xn--bcher-kva.example',
    text: 'xn--bcher-kva.example',
  },
])('it brings in once two entries that differ in $case, blocked when either is', (entry) => {
  const plan = collectPlacePlan(
    buildMockV1PlaceSource(
      [
        buildMockV1PlaceRow({ domain: entry.one }),
        buildMockV1PlaceRow({
          placeID: 'p-2',
          shortID: 'bb2',
          domain: entry.other,
          name: 'The shop',
          addedSequence: 7,
        }),
      ],
      [entry.other],
    ),
  );

  expect(plan).toStrictEqual({
    places: [
      {
        text: entry.text,
        kind: 'site',
        level: 'blocked',
        name: 'The shop',
        addedBy: 'you',
        atMs: 6000,
        entry: { placeID: 'p-1', shortID: 'aa1' },
        sequences: [6, 7, 8],
      },
    ],
    historyPayloads: new Map(),
    hasOldBlocks: true,
    refusals: [],
    excluded: [{ table: 'places', rows: 1, reason: 'another entry of a place that comes in once' }],
  });
});

test('it refuses a blocked chat handle by its short ID, and never by its words', () => {
  const plan = collectPlacePlan(
    buildMockV1PlaceSource(
      [buildMockV1PlaceRow({ kind: 'handle', domain: null })],
      ['chat:12345'],
      {
        6: { key: { kind: 'handle', channel: 'chat', id: '12345' }, name: null },
      },
    ),
  );

  expect(plan.refusals).toStrictEqual([
    {
      code: 'place-block-unreadable',
      detail: expect.toSatisfy(
        (detail: string) => detail.includes('the place aa1') && !detail.includes('12345'),
      ),
    },
  ]);
});

test('it refuses a block it can not read by where the rule lists it, when no entry holds it', () => {
  const plan = collectPlacePlan(buildMockV1PlaceSource([], ['shop.example', 'sam at shop']));

  expect(plan.refusals).toStrictEqual([
    {
      code: 'place-block-unreadable',
      detail: expect.toSatisfy(
        (detail: string) =>
          detail.includes("entry 2 of v1's rule place-blocked") && !detail.includes('sam at shop'),
      ),
    },
  ]);
});

test.each([
  { case: 'has no version', rule: null },
  { case: 'holds no JSON', rule: '{' },
  { case: 'is no deny', rule: '{"outcome":"ask","destinations":["shop.example"]}' },
  { case: 'names no place', rule: '{"outcome":"deny"}' },
  { case: 'names a keyword', rule: '{"outcome":"deny","destinations":["@known"]}' },
])('it refuses a rule of blocked places that $case', (entry) => {
  const plan = collectPlacePlan({
    ...buildMockV1PlaceSource([]),
    blockRules: [{ ruleID: 'place-blocked-personal', rule: entry.rule, changedAtMs: 9000 }],
  });

  expect(plan.refusals).toStrictEqual([
    {
      code: 'place-blocks-unreadable',
      detail: expect.stringContaining('place-blocked-personal'),
    },
  ]);
});

test('it refuses an entry whose record is missing', () => {
  const row = buildMockV1PlaceRow({ addedSequence: 99 });
  const plan = collectPlacePlan(buildMockV1PlaceSource([row]));

  expect(plan.refusals).toStrictEqual([
    { code: 'place-record-missing', detail: expect.stringContaining('aa1') },
  ]);
});

test('it counts each removal beside the places', () => {
  expect(
    collectPlacePlan({ ...buildMockV1PlaceSource([]), removalCount: 2 }).excluded,
  ).toStrictEqual([
    {
      table: 'place_removals',
      rows: 2,
      reason: 'the removal of a place, which stays out with it',
    },
  ]);
});

test('it counts each change to a block rule that loses its list, and each that loses its reason', () => {
  const change = {
    changeID: 'c-1',
    ruleID: 'place-blocked',
    changedBy: 'owner',
    reason: 'Added a place to the blocked rule',
    hasRule: true,
  } as const;

  const plan = collectPlacePlan({
    ...buildMockV1PlaceSource([]),
    blockRuleChanges: [
      { ...change, sequence: 11 },
      { ...change, sequence: 12, reason: 'No more of shop.example' },
      { ...change, sequence: 13, hasRule: false },
    ],
  });

  expect({ changed: [...plan.historyPayloads.keys()], excluded: plan.excluded }).toStrictEqual({
    changed: [11, 12, 13],
    excluded: [
      { table: 'records', rows: 2, reason: expect.stringContaining('the list') },
      { table: 'records', rows: 1, reason: expect.stringContaining('the reason') },
    ],
  });
});

test('it keeps the words of a record only when its place comes in', () => {
  const plan = collectPlacePlan({
    ...buildMockV1PlaceSource(
      [
        buildMockV1PlaceRow({ isRemoved: true }),
        buildMockV1PlaceRow({
          placeID: 'p-2',
          shortID: 'bb2',
          kind: 'address',
          domain: null,
          addedSequence: 7,
        }),
      ],
      [],
      { 7: { key: { kind: 'address', address: 'sam@shop.example' }, name: 'Sam' } },
    ),
    records: [
      {
        sequence: 6,
        atMs: 6000,
        placeID: 'p-1',
        payload: { placeID: 'p-1', domain: 'shop.example', name: 'The shop' },
        fields: null,
      },
      {
        sequence: 7,
        atMs: 7000,
        placeID: 'p-2',
        payload: { placeID: 'p-2' },
        fields: { key: { kind: 'address', address: 'sam@shop.example' }, name: 'Sam' },
      },
      { sequence: 8, atMs: 8000, placeID: 'p-1', payload: { placeID: 'p-1' }, fields: null },
    ],
  });

  expect({ kept: plan.historyPayloads, excluded: plan.excluded }).toStrictEqual({
    kept: new Map([[6, { placeID: 'p-1', isTextLeftOut: true }]]),
    excluded: [
      { table: 'places', rows: 1, reason: expect.stringContaining('removed') },
      { table: 'records', rows: 1, reason: expect.stringContaining('words') },
    ],
  });
});
