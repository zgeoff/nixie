import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { buildTestFerry } from '../test-utils/build-test-ferry.ts';
import type { Harbour } from '../test-utils/build-test-ferry.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { PolicyInput } from '../types.ts';

async function setupTest() {
  const harbour: Harbour = {
    places: new Map(),
    cross: () => Promise.resolve('crossed'),
    look: () => Promise.resolve('unknown'),
    crossings: [],
  };

  const judged: PolicyInput[] = [];

  const asks = new Set<string>();

  const testHost = await startTestHost({
    features: [buildTestFerry(harbour)],
    workers: 'running',
    policy: (_wired, input) => {
      judged.push(input);

      return Promise.resolve({
        kind: input.check.kind === 'new' && asks.has(input.operation) ? 'ask' : 'allow',
        reason: { text: 'as the test says', credits: [] },
      });
    },
  });

  const you = testHost.capability();

  return {
    ...testHost,
    harbour,
    judged,
    asks,
    you,
    readCard: async () => {
      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', listed.kind);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one card is open and drawn');

      return { id: question.id, ...question.description };
    },
  };
}

test('it gives the policy the places of an action, parsed', async () => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', {
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: ['https://API.post.example:443'],
  });

  await ctx.you.act('ferry.cross', { route: 'north' });

  expect(ctx.judged[0]?.impact).toStrictEqual({
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: [{ origin: 'https://api.post.example', within: null }],
    uses: [],
    price: 0,
  });
});

test('it fails an action that names a contact with a path, before the policy is asked', async () => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', { contacts: ['https://api.post.example/send'] });

  const result = await ctx.you.act('ferry.cross', { route: 'north' });

  expect({ result, asked: ctx.judged.length }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: expect.stringContaining('https://api.post.example/send is not a contact'),
    },
    asked: 0,
  });
});

test.each([
  ['any site', 'any' as const],
  ['nothing', []],
])('it sends for an action that names no destination and contacts %s', async (_name, contacts) => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', { contacts });

  await ctx.you.act('ferry.cross', { route: 'north' });

  await waitForQuiet();

  expect(ctx.harbour.crossings).toStrictEqual(['north']);
});

test('it sends nothing for an action that says nothing of where it goes', async () => {
  const ctx = await setupTest();
  const result = await ctx.you.act('ferry.cross', { route: 'north' });

  await waitForQuiet();

  expect({ kind: result.kind, crossings: ctx.harbour.crossings }).toStrictEqual({
    kind: 'failed',
    crossings: [],
  });
});

test('it lets an operation with no send name the places its feature will look at', async () => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', { contacts: ['https://tide.example'] });

  const result = await ctx.you.act('ferry.watch', { route: 'north' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: null,
    sources: [],
    changed: 'north',
  });
});

test('it fails an operation with no send that names a destination itself', async () => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', { destinations: [{ kind: 'host', id: 'tide.example' }] });

  const result = await ctx.you.act('ferry.watch', { route: 'north' });

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'ferry.watch reaches a destination but declares no send',
  });
});

test('it names on the card each contact that is not a destination', async () => {
  const ctx = await setupTest();

  ctx.asks.add('ferry.cross');

  ctx.harbour.places.set('north', {
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: ['https://shop.example', 'https://api.post.example'],
  });

  await ctx.you.act('ferry.cross', { route: 'north' });

  const card = await ctx.readCard();

  expect(card.value.fields).toStrictEqual([
    { label: 'Route', value: 'north', edit: { path: ['route'], kind: 'text' } },
    { label: 'Contacts', value: 'https://api.post.example' },
  ]);
});

test.each([
  ['origin', 'https://other.example'],
  ['port', 'https://api.post.example:8443'],
  ['range', { origin: 'https://api.post.example', within: '192.168.1.0/24' }],
])('it makes an open card stale when a contact changes its %s', async (_name, contact) => {
  const ctx = await setupTest();

  ctx.asks.add('ferry.cross');
  ctx.harbour.places.set('north', { contacts: ['https://api.post.example'] });

  await ctx.you.act('ferry.cross', { route: 'north' });

  const card = await ctx.readCard();

  ctx.harbour.places.set('north', { contacts: [contact] });

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.version,
  });

  const { id: _id, ...current } = await ctx.readCard();

  expect({ answered, crossings: ctx.harbour.crossings }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'stale', current: current.value },
      sources: [
        { type: 'kernel.question', id: card.id },
        { type: 'kernel.action', id: expect.any(String) },
      ],
    },
    crossings: [],
  });

  expect(current.version).not.toBe(card.version);
});

test('it makes an open card stale when a contact moves between two sites that the card names', async () => {
  const ctx = await setupTest();

  const destinations = [
    { kind: 'host', id: 'north.example' },
    { kind: 'host', id: 'south.example' },
  ];

  ctx.asks.add('ferry.cross');
  ctx.harbour.places.set('north', { destinations, contacts: ['https://north.example'] });

  await ctx.you.act('ferry.cross', { route: 'north' });

  const card = await ctx.readCard();

  ctx.harbour.places.set('north', { destinations, contacts: ['https://south.example'] });

  const answered = await ctx.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.version,
  });

  const current = await ctx.readCard();

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'stale', current: current.value },
    sources: [
      { type: 'kernel.question', id: card.id },
      { type: 'kernel.action', id: expect.any(String) },
    ],
  });
});

test('it keeps the places of each ruling for the attempts and probes to come', async () => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', {
    contacts: [{ origin: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }],
  });

  await ctx.you.act('ferry.watch', { route: 'north' });

  const [ruled] = await ctx.readKindPayloads('kernel.action-ruled');

  expect(ruled).toStrictEqual({
    kind: 'present',
    payload: {
      text: 'as the test says',
      credits: [],
      contacts: [{ origin: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }],
    },
  });
});

test('it lets a send to one service go while four to another get no answer', async () => {
  const ctx = await setupTest();

  const silent = Promise.withResolvers<string>();
  const slow = ['north', 'south', 'east', 'west', 'far north'];

  for (const route of slow) {
    ctx.harbour.places.set(route, { contacts: ['https://silent.example'] });
  }

  ctx.harbour.places.set('home', { contacts: ['https://quick.example'] });

  ctx.harbour.cross = (route) => (route === 'home' ? Promise.resolve('crossed') : silent.promise);

  for (const route of [...slow, 'home']) {
    await ctx.you.act('ferry.cross', { route });
  }

  await waitForQuiet();

  const before = [...ctx.harbour.crossings];

  silent.resolve('late');

  await waitForQuiet();

  expect({ before, after: ctx.harbour.crossings }).toStrictEqual({
    before: ['north', 'south', 'east', 'west', 'home'],
    after: ['north', 'south', 'east', 'west', 'home', 'far north'],
  });
});

test('it moves a later attempt to the lane of the service it goes to now', async () => {
  const ctx = await setupTest();

  const silent = Promise.withResolvers<string>();
  const slow = ['south', 'east', 'west', 'far north'];

  for (const route of ['north', ...slow]) {
    ctx.harbour.places.set(route, { contacts: ['https://silent.example'] });
  }

  ctx.harbour.cross = (route) =>
    route === 'north'
      ? Promise.reject(
          new SendRefusedError('the tide is out', { changed: 'nothing', canClear: true }),
        )
      : silent.promise;

  await ctx.you.act('ferry.cross', { route: 'north' });

  await waitForQuiet();

  // The next attempt finds the new place, and the one after goes out in its lane.
  ctx.harbour.places.set('north', { contacts: ['https://quick.example'] });
  ctx.clock.advance(30_000);

  await waitForQuiet();

  ctx.clock.advance(110_000);

  await waitForQuiet();

  for (const route of slow) {
    await ctx.you.act('ferry.cross', { route });
  }

  await waitForQuiet();

  ctx.clock.advance(15_000);

  await waitForQuiet();

  expect(ctx.harbour.crossings).toStrictEqual(['north', 'north', ...slow, 'north']);

  silent.resolve('late');
});
