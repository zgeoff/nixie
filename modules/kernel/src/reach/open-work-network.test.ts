import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildTestFerry } from '../test-utils/build-test-ferry.ts';
import type { Harbour } from '../test-utils/build-test-ferry.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { createTestPassNetwork } from '../test-utils/create-test-pass-network.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { Reach, Ruling, ServiceContext } from '../types.ts';

async function setupTest() {
  const harbour: Harbour = {
    places: new Map([['north', { contacts: ['https://north.example'] }]]),
    cross: () => Promise.resolve('crossed'),
    look: () => Promise.resolve('unknown'),
    crossings: [],
  };

  const net = createTestPassNetwork();

  // What the rules say of each place that work with no action names, and of the assistant's calls.
  const rules: {
    readonly places: Map<string, Ruling['kind'] | 'fault'>;
    ofCalls: Ruling['kind'];
  } = { places: new Map(), ofCalls: 'allow' };

  const asked: unknown[] = [];
  const held: { context: ServiceContext | null } = { context: null };

  const radio = buildTestService({
    key: 'radio',
    start: (_uses, context) => {
      held.context = context;

      return { works: ['ferry.listen', 'trips.listen'] };
    },
  });

  const testHost = await startTestHost({
    features: [buildTestFerry(harbour)],
    services: [radio.service],
    network: net.network,
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
    policy: (_wired, input) => {
      const [contact] = input.impact.contacts === 'any' ? [] : input.impact.contacts;
      const isReach = input.check.kind === 'reach';

      if (isReach) {
        asked.push(input);
      }

      const placeKind = rules.places.get(contact?.origin ?? '') ?? 'allow';
      const callKind = input.actor.id === 'assistant' ? rules.ofCalls : 'allow';

      if (isReach && placeKind === 'fault') {
        return Promise.reject(new Error('the rules table was busy'));
      }

      return Promise.resolve({
        kind: isReach && placeKind !== 'fault' ? placeKind : callKind,
        reason: { text: 'the test says so', credits: [] },
      });
    },
  });

  const you = testHost.capability();

  const over = new AbortController();

  return {
    ...testHost,
    harbour,
    net,
    rules,
    asked,
    you,
    over,
    open: (reaches: readonly Reach[], feature = 'ferry') => {
      invariant(held.context !== null, 'the service has started');

      return held.context.openNetwork({
        feature,
        work: feature === 'ferry' ? 'ferry.listen' : 'trips.listen',
        reaches,
        signal: over.signal,
      });
    },
    readRefused: async () => {
      const status = await you.act('kernel.status', {});

      invariant(status.kind === 'done', status.kind);

      return status.value.refusedPlaces;
    },
    watch: async () => {
      const watched = await you.act('ferry.watch', { route: 'north' });

      invariant(watched.kind === 'done', watched.kind);

      return watched.actionID;
    },

    // The assistant watches the north route, and the user approves its card when there is one.
    watchAsAssistant: async () => {
      const assistant = testHost.host.capability({ id: 'assistant', label: 'Assistant' }, [
        'ferry.watch',
      ]);

      const watched = await assistant.act('ferry.watch', { route: 'north' });
      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', listed.kind);

      for (const question of listed.value) {
        invariant(question.description.kind === 'drawn', 'the card is drawn');

        await you.act('kernel.answer', {
          questionID: question.id,
          choice: 'approve',
          edits: [],
          seenDescriptionVersion: question.description.version,
        });
      }

      invariant('actionID' in watched, watched.kind);

      return watched.actionID;
    },
  };
}

test('it opens a network to a place the rules allow', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.fetch('https://north.example/feed');

  expect({ refused: opened.refused, requests: ctx.net.requests }).toStrictEqual({
    refused: [],
    requests: ['https://north.example/feed'],
  });
});

test('it asks the rules about the place as a read by the feature itself', async () => {
  const ctx = await setupTest();

  await ctx.open([{ origin: 'https://north.example' }]);

  expect(ctx.asked).toMatchObject([
    {
      check: { kind: 'reach', work: 'ferry.listen' },
      actor: { id: 'system/ferry' },
      effects: ['ferry.listen'],
      impact: {
        changesData: false,
        destinations: [{ kind: 'host', id: 'north.example' }],
        contacts: [{ origin: 'https://north.example', within: null }],
      },
    },
  ]);
});

test('it refuses a place the work never named, and one it could not read', async () => {
  const ctx = await setupTest();

  const opened = await ctx.open([
    { origin: 'https://north.example' },
    { origin: 'north.example/feed' },
  ]);

  const sent = opened.network.fetch('https://south.example/feed');

  await expect(sent).rejects.toMatchObject({ name: 'PlaceRefusedError' });

  expect({ refused: opened.refused, requests: ctx.net.requests }).toStrictEqual({
    refused: [{ origin: 'a malformed address', reason: expect.any(String) }],
    requests: [],
  });
});

test('it reaches the other places of the work when the rules deny one', async () => {
  const ctx = await setupTest();

  ctx.rules.places.set('https://north.example', 'deny');

  const opened = await ctx.open([
    { origin: 'https://north.example' },
    { origin: 'https://south.example' },
  ]);

  const refused = opened.network.fetch('https://north.example/feed');

  await expect(refused).rejects.toMatchObject({ name: 'PlaceRefusedError' });

  await opened.network.fetch('https://south.example/feed');

  expect({ refused: opened.refused, requests: ctx.net.requests }).toStrictEqual({
    refused: [{ origin: 'https://north.example', reason: 'the test says so' }],
    requests: ['https://south.example/feed'],
  });
});

test('it refuses a place the rules ask about, and names the rule that would allow it', async () => {
  const ctx = await setupTest();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  expect(opened.refused).toStrictEqual([
    {
      origin: 'https://north.example',
      reason:
        'the test says so, and nobody sees a question from background work. Add a rule that allows ferry.listen',
    },
  ]);
});

test('it reaches a place the rules ask about when the user did the action that named it', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);

  expect(opened.refused).toBeEmpty();
});

test('it reaches a place the rules ask about when the user approved the action that named it', async () => {
  const ctx = await setupTest();

  ctx.rules.ofCalls = 'ask';

  const actionID = await ctx.watchAsAssistant();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);

  expect(opened.refused).toBeEmpty();
});

test('it refuses a place the rules deny, whatever covers it', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  ctx.rules.places.set('https://north.example', 'deny');

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);

  expect(opened.refused).toBeArrayOfSize(1);
});

test('it takes no cover from an action that a rule alone allowed', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watchAsAssistant();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);

  expect(opened.refused).toBeArrayOfSize(1);
});

test('it takes no cover for another range of the place', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([
    { origin: 'https://north.example', within: '192.168.1.0/24', coveredBy: actionID },
  ]);

  expect(opened.refused).toBeArrayOfSize(1);
});

test('it takes no cover from the action of another feature', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open(
    [{ origin: 'https://north.example', coveredBy: actionID }],
    'trips',
  );

  expect(opened.refused).toBeArrayOfSize(1);
});

test('it takes no cover from an action that the user forgot', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);

  expect(opened.refused).toBeArrayOfSize(1);
});

test('it records a ruling that is new or has changed, and no other', async () => {
  const ctx = await setupTest();

  await ctx.open([{ origin: 'https://north.example' }]);
  await ctx.open([{ origin: 'https://north.example' }]);

  ctx.rules.places.set('https://north.example', 'deny');

  await ctx.open([{ origin: 'https://north.example' }]);

  const payloads = await ctx.readKindPayloads('kernel.reach-ruled');

  expect(payloads).toStrictEqual([
    {
      kind: 'present',
      payload: {
        feature: 'ferry',
        origin: 'https://north.example',
        within: null,
        reason: 'the test says so',
      },
    },
    {
      kind: 'present',
      payload: {
        feature: 'ferry',
        origin: 'https://north.example',
        within: null,
        reason: 'the test says so',
      },
    },
  ]);
});

test('it refuses a place and records nothing when the rules can not say', async () => {
  const ctx = await setupTest();

  ctx.rules.places.set('https://north.example', 'fault');

  const opened = await ctx.open([{ origin: 'https://north.example' }]);
  const payloads = await ctx.readKindPayloads('kernel.reach-ruled');

  expect({ refused: opened.refused, payloads }).toStrictEqual({
    refused: [{ origin: 'https://north.example', reason: expect.any(String) }],
    payloads: [],
  });
});

test('it shows a refused place in the health until the rules allow it', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(5000);
  ctx.rules.places.set('https://north.example', 'deny');

  await ctx.open([{ origin: 'https://north.example' }]);

  ctx.clock.advance(5000);

  await ctx.open([{ origin: 'https://north.example' }]);

  const refused = await ctx.readRefused();

  ctx.rules.places.set('https://north.example', 'allow');

  await ctx.open([{ origin: 'https://north.example' }]);

  const after = await ctx.readRefused();

  expect({ refused, after }).toStrictEqual({
    refused: [
      {
        work: 'ferry.listen',
        origin: 'https://north.example',
        reason: 'the test says so',
        sinceMs: 5000,
      },
    ],
    after: [],
  });
});

test('it drops a refused place from the health once the work names it no longer', async () => {
  const ctx = await setupTest();

  ctx.rules.places.set('https://north.example', 'deny');

  await ctx.open([{ origin: 'https://north.example' }]);
  await ctx.open([{ origin: 'https://south.example' }]);

  const refused = await ctx.readRefused();

  expect(refused).toBeEmpty();
});

test('it asks the rules again before a request once a ruling is a minute old', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  ctx.rules.places.set('https://north.example', 'deny');
  ctx.clock.advance(59_999);

  await opened.network.fetch('https://north.example/feed');

  ctx.clock.advance(1);

  const refused = opened.network.fetch('https://north.example/feed');

  await expect(refused).rejects.toMatchObject({ name: 'PlaceRefusedError' });

  expect(ctx.net.requests).toStrictEqual(['https://north.example/feed']);
});

test('it closes an open socket within a minute of a deny', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  ctx.rules.places.set('https://north.example', 'deny');
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.net.sockets[0]?.over.reason).toMatchObject({ name: 'PlaceRefusedError' });
  });
});

test('it closes a socket within a minute of a deny, though another request asked in between', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  ctx.clock.advance(30_000);

  await opened.network.connect('wss://north.example/live');

  // This request has the rules asked again, 60 seconds after the opening asked them.
  ctx.clock.advance(31_000);

  await opened.network.fetch('https://north.example/feed');

  // The socket's own look comes 60 seconds after it opened, when that ruling is 29 seconds old.
  ctx.rules.places.set('https://north.example', 'deny');
  ctx.clock.advance(29_000);

  await waitForQuiet();

  expect(ctx.net.sockets.map((socket) => socket.over.aborted)).toStrictEqual([true]);
});

test.each([
  ['the rules still allow it', 'allow'],
  ['the rules can not say', 'fault'],
] as const)('it leaves an open socket alone while %s', async (_name, kind) => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  ctx.rules.places.set('https://north.example', kind);
  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.aborted).toBeFalse();
});

test('it leaves an open socket alone when the user forgets something else', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');
  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.aborted).toBeFalse();
});

test('it cuts off a socket once the work ends', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  opened.close();

  expect(ctx.net.sockets[0]?.over.aborted).toBeTrue();
});

test('it goes out while a restored store waits for the user', async () => {
  const ctx = await setupTest();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.fetch('https://north.example/feed');

  expect(ctx.net.requests).toStrictEqual(['https://north.example/feed']);
});
