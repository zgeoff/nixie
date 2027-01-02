import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { PlaceRefusedError } from '../network/place-refused-error.ts';
import { buildTestFerry } from '../test-utils/build-test-ferry.ts';
import type { Harbour } from '../test-utils/build-test-ferry.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { createTestPassNetwork } from '../test-utils/create-test-pass-network.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { Reach, Ruling, ServiceContext, WorkNetworkOptions } from '../types.ts';

async function setupTest(formerOperations: ReadonlyMap<string, string> = new Map()) {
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
    blockedActor?: string;
    onReach?: () => void;
  } = { places: new Map(), ofCalls: 'allow' };

  const asked: unknown[] = [];
  const held: { context: ServiceContext | null } = { context: null };

  const createRadio = () =>
    buildTestService({
      key: 'radio',
      start: (_uses, context) => {
        held.context = context;

        return { works: ['ferry.listen', 'trips.listen'] };
      },
    });

  const ports = createKernelPorts();

  const testHost = await startTestHost({
    ports,
    features: [buildTestFerry(harbour)],
    formerOperations,
    services: [createRadio().service],
    network: net.network,
    authority: {
      questionAccess: (id) => (id === 'owner' ? 'answer' : 'hidden'),
      coversContact: (id) => id === 'owner',
    },
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
    policy: (_wired, input) => {
      const [contact] = input.impact.contacts === 'any' ? [] : input.impact.contacts;
      const isReach = input.check.kind === 'reach';

      if (isReach) {
        rules.onReach?.();
        asked.push(input);
      }

      const placeKind =
        input.actor.id === rules.blockedActor
          ? 'deny'
          : (rules.places.get(contact?.origin ?? '') ?? 'allow');

      const callKind = input.actor.id === 'assistant' ? rules.ofCalls : 'allow';

      if (isReach && placeKind === 'fault') {
        return Promise.reject(new Error('the rules table was busy'));
      }

      return Promise.resolve({
        kind: isReach && placeKind !== 'fault' ? placeKind : callKind,
        reason: {
          text: 'the test says so',
          credits: isReach ? [{ item: { type: 'ferry.route', id: 'rule-1' }, version: 1 }] : [],
        },
      });
    },
  });

  const you = testHost.capability();

  const over = new AbortController();

  return {
    ...testHost,
    ports,
    net,
    rules,
    asked,
    you,
    over,
    open: (
      reaches: readonly Reach[],
      changes: Partial<
        Pick<WorkNetworkOptions, 'feature' | 'work' | 'runsWhileHeld' | 'origin' | 'signal'>
      > = {},
    ) => {
      invariant(held.context !== null, 'the service has started');

      return held.context.openNetwork({
        feature: 'ferry',
        work: 'ferry.listen',
        reaches,
        signal: over.signal,
        ...changes,
      });
    },
    restartRadio: () => testHost.restart([buildTestFerry(harbour)], [createRadio().service]),
    retireWatch: () => {
      const kit = defineFeature<object>()({ name: 'ferry', subjects: {}, migrations: [] });

      return testHost.restart([kit.feature({ operations: {} })], [createRadio().service]);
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

test('it checks each resource against the original caller and the running feature', async () => {
  const ctx = await setupTest();

  const uses = [{ type: 'ferry.ticket', id: 'outbound' }];
  const actor = { id: 'assistant', label: 'Assistant' };
  const cause = [{ type: 'trips.plan', id: 'tour' }];
  const scope = { uses, input: { purpose: 'boarding' } };
  const reaches = [{ origin: 'https://north.example', scope }];
  const origin = { actor, cause, onlyUses: [], mayUse: () => false };

  const live = await ctx.open(reaches, { origin });

  expect(live.refused).toStrictEqual([]);

  expect(ctx.asked).toMatchObject([
    { actor: { id: 'system/ferry' }, impact: { uses } },
    { actor, cause, input: scope.input, impact: { uses } },
  ]);

  const limited = await ctx.open(reaches, {
    origin: { ...origin, onlyUses: [{ type: 'ferry.ticket', in: [] }] },
  });

  expect(limited.refused).toHaveLength(1);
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

  await expect(sent).rejects.toBeInstanceOf(PlaceRefusedError);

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

  await expect(refused).rejects.toBeInstanceOf(PlaceRefusedError);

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

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }], {
    feature: 'trips',
    work: 'trips.listen',
  });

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
        actorID: null,
        origin: 'https://north.example',
        within: null,
        reason: 'the test says so',
      },
    },
    {
      kind: 'present',
      payload: {
        feature: 'ferry',
        actorID: null,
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

  const first = await ctx.open([{ origin: 'https://north.example' }]);

  first.close();
  ctx.clock.advance(5000);

  const second = await ctx.open([{ origin: 'https://north.example' }]);

  second.close();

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

  const first = await ctx.open([{ origin: 'https://north.example' }]);

  first.close();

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

  await expect(refused).rejects.toBeInstanceOf(PlaceRefusedError);

  expect(ctx.net.requests).toStrictEqual(['https://north.example/feed']);
});

test('it closes an open socket within a minute of a deny', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  ctx.rules.places.set('https://north.example', 'deny');
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.net.sockets[0]?.over.reason).toBeInstanceOf(PlaceRefusedError);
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

test('it leaves an open socket alone while the rules still allow it', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect({ asked: ctx.asked.length, over: ctx.net.sockets[0]?.over.aborted }).toStrictEqual({
    asked: 3,
    over: false,
  });
});

test('it closes an open socket when the rules can no longer say', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  ctx.rules.places.set('https://north.example', 'fault');
  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.reason).toBeInstanceOf(PlaceRefusedError);
});

test('it closes a socket within a minute of a deny once its messages are read no more', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);
  const socket = await opened.network.connect('wss://north.example/live');

  await socket.messages[Symbol.asyncIterator]().return?.();

  ctx.rules.places.set('https://north.example', 'deny');
  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.aborted).toBeTrue();
});

test('it asks the rules before each socket, however fresh the ruling', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  ctx.rules.places.set('https://north.example', 'deny');

  const opening = opened.network.connect('wss://north.example/live');

  await expect(opening).rejects.toBeInstanceOf(PlaceRefusedError);

  expect(ctx.net.sockets).toBeEmpty();
});

test('it closes an open socket within a minute of a deny, though the clock was set back', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(3_600_000);

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  await opened.network.connect('wss://north.example/live');

  ctx.clock.setBack(3_600_000);
  ctx.rules.places.set('https://north.example', 'deny');
  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.net.sockets[0]?.over.reason).toBeInstanceOf(PlaceRefusedError);
});

test('it refuses a new socket to a place that a rule denies once the clock was set back', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(3_600_000);

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  ctx.clock.setBack(3_600_000);
  ctx.rules.places.set('https://north.example', 'deny');

  const opening = opened.network.connect('wss://north.example/live');

  await expect(opening).rejects.toBeInstanceOf(PlaceRefusedError);

  expect(ctx.net.sockets).toBeEmpty();
});

test.each([
  ['a minute', 60_000],
  ['as long as it was set back', 3_600_000],
] as const)(
  'it asks the rules again before a request once %s has passed since the clock was set back',
  async (_name, passedMs) => {
    const ctx = await setupTest();

    ctx.clock.advance(3_600_000);

    const opened = await ctx.open([{ origin: 'https://north.example' }]);

    ctx.clock.setBack(3_600_000);
    ctx.rules.places.set('https://north.example', 'deny');
    ctx.clock.advance(passedMs);

    await waitForQuiet();

    const refused = opened.network.fetch('https://north.example/feed');

    await expect(refused).rejects.toBeInstanceOf(PlaceRefusedError);

    expect(ctx.net.requests).toBeEmpty();
  },
);

test('it goes on reaching an allowed place after the clock was set back', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(3_600_000);

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  ctx.clock.setBack(3_600_000);

  await opened.network.fetch('https://north.example/feed');
  await opened.network.fetch('https://north.example/feed');

  expect({ asked: ctx.asked.length, requests: ctx.net.requests.length }).toStrictEqual({
    asked: 1,
    requests: 2,
  });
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

test('it goes out while a restored store waits for the user, for work that goes on then', async () => {
  const ctx = await setupTest();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });

  const opened = await ctx.open([{ origin: 'https://north.example' }], { runsWhileHeld: true });

  await opened.network.fetch('https://north.example/feed');

  expect(ctx.net.requests).toStrictEqual(['https://north.example/feed']);
});

test('it reaches nothing while a restored store waits for the user, for any other work', async () => {
  const ctx = await setupTest();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  const sent = opened.network.fetch('https://north.example/feed');

  await expect(sent).rejects.toThrow('nixie runs on a restored copy');

  expect({ requests: ctx.net.requests, refused: opened.refused }).toStrictEqual({
    requests: [],
    refused: [
      {
        origin: 'https://north.example',
        reason: 'nixie runs on a restored copy, and waits until you resume it',
      },
    ],
  });
});

test('it leaves a place refused for a minute after the rules could not say', async () => {
  const ctx = await setupTest();

  ctx.rules.places.set('https://north.example', 'fault');

  const opened = await ctx.open([{ origin: 'https://north.example' }]);

  ctx.rules.places.set('https://north.example', 'allow');

  const refused = opened.network.fetch('https://north.example/feed');

  await expect(refused).rejects.toMatchObject({ canClear: true });

  ctx.clock.advance(60_000);

  await opened.network.fetch('https://north.example/feed');

  expect(ctx.net.requests).toStrictEqual(['https://north.example/feed']);
});

test('it stops at the next request once the user forgets the action that covers the place', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  ctx.rules.places.set('https://north.example', 'ask');

  const opened = await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);

  await opened.network.fetch('https://north.example/feed');
  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const refused = opened.network.fetch('https://north.example/feed');

  await expect(refused).rejects.toBeInstanceOf(PlaceRefusedError);

  expect(ctx.net.requests).toBeArrayOfSize(1);
});

test('it keeps a ruling when the action that covered it is forgotten', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  await ctx.open([{ origin: 'https://north.example', coveredBy: actionID }]);
  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const payloads = await ctx.readKindPayloads('kernel.reach-ruled');

  expect(payloads).toMatchObject([{ kind: 'present' }]);
});

test('it records one ruling for a place that the work names twice, and keeps it when a source is forgotten', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.watch();

  await ctx.open([
    { origin: 'https://north.example', coveredBy: actionID },
    { origin: 'https://north.example:443' },
  ]);

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const payloads = await ctx.readKindPayloads('kernel.reach-ruled');

  expect(payloads).toMatchObject([{ kind: 'present' }]);
});

test('it shows a place it could not read in the health', async () => {
  const ctx = await setupTest();

  await ctx.open([{ origin: 'north.example/feed' }]);

  const refused = await ctx.readRefused();

  expect(refused).toMatchObject([{ work: 'ferry.listen', origin: 'a malformed address' }]);
});

test('it keeps a refused place in the health while an opening that names it is still going', async () => {
  const ctx = await setupTest();

  ctx.rules.places.set('https://north.example', 'deny');

  const first = await ctx.open([{ origin: 'https://north.example' }]);

  await ctx.open([{ origin: 'https://south.example' }]);

  const during = await ctx.readRefused();

  first.close();

  await ctx.open([{ origin: 'https://south.example' }]);

  const after = await ctx.readRefused();

  expect({ during: during.length, after }).toStrictEqual({ during: 1, after: [] });
});

test('it refuses work that the service did not list', async () => {
  const ctx = await setupTest();

  expect(() => ctx.open([{ origin: 'https://north.example' }], { work: 'ferry.sail' })).toThrow(
    'the radio service lists ferry.sail in its works',
  );
});

test.each([false, true])(
  'it keeps an approval within the worker, requester and audience it covered with a scoped reach of %s',
  async (scoped) => {
    const ctx = await setupTest();

    const watch = (requesterID: string, audience: string[]) =>
      ctx.capability(['ferry.watch'], {
        work: { caller: 'ferry', requesterID, audience },
      });

    const first = watch('owner', ['owner']);

    const granted = await first.act('ferry.watch', { route: 'north' });

    invariant(granted.kind === 'done');

    ctx.rules.places.set('https://north.example', 'ask');

    const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: { route: 'north' } };

    const reaches = [
      {
        origin: 'https://north.example',
        coveredBy: granted.actionID,
        ...(scoped ? { scope } : {}),
      },
    ];

    const own = await ctx.open(reaches, { origin: first.origin });

    const broader = await ctx.open(reaches, {
      origin: watch('owner', ['owner', 'assistant']).origin,
    });

    const other = await ctx.open(reaches, { origin: watch('assistant', ['owner']).origin });
    const background = await ctx.open(reaches);

    expect([own, broader, other, background].map((opened) => opened.refused.length)).toStrictEqual([
      0, 1, 1, 1,
    ]);
  },
);

test('it accepts a retired operation only as historical cover for the original feature and place', async () => {
  const ctx = await setupTest(new Map([['ferry.watch', 'ferry']]));
  const actionID = await ctx.watch();

  const origin = 'https://north.example';
  const reach = { origin, coveredBy: actionID };

  ctx.rules.places.set(origin, 'ask');

  const restarted = await ctx.retireWatch();
  const covered = await ctx.open([reach]);
  const other = await ctx.open([reach], { feature: 'trips', work: 'trips.listen' });

  ctx.rules.places.set(origin, 'deny');

  const denied = await ctx.open([reach]);
  const retired = await restarted.capability().actByName('ferry.watch', { route: 'north' });

  expect(covered.refused).toBeEmpty();
  expect(other.refused).toHaveLength(1);
  expect(denied.refused).toHaveLength(1);
  expect(retired.kind).toBe('unreachable');
});

test('it records two callers separately and keeps a refusal through the other caller’s success', async () => {
  const ctx = await setupTest();

  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: { purpose: 'boarding' } };
  const reaches = [{ origin: place, scope }];

  const denied = ctx.host.capability({ id: 'assistant', label: 'Assistant' }, [
    'ferry.watch',
  ]).origin;

  const allowed = ctx.you.origin;

  ctx.rules.blockedActor = denied.actor.id;

  for (const origin of [denied, allowed, denied, allowed]) {
    const network = await ctx.open(reaches, { origin });

    network.close();
    ctx.clock.advance(1000);
  }

  const refused = await ctx.readRefused();
  const history = await ctx.readKindPayloads('kernel.reach-ruled');

  expect([history.length, refused.length]).toStrictEqual([2, 1]);

  expect(history).toMatchObject([
    { kind: 'present', payload: { actorID: denied.actor.id } },
    { kind: 'present', payload: { actorID: allowed.actor.id } },
  ]);

  expect(refused[0]?.sinceMs).toBe(0);
  delete ctx.rules.blockedActor;

  const resumed = await ctx.open(reaches, { origin: denied });

  resumed.close();

  const after = await ctx.readRefused();

  expect(after).toBeEmpty();
});

test('it keeps a refusal when the same caller uses a different ticket at that site', async () => {
  const ctx = await setupTest();

  const place = 'https://north.example';
  const origin = ctx.you.origin;

  const reach = (id: string) => ({
    origin: place,
    scope: { uses: [{ type: 'ferry.ticket', id }], input: { purpose: 'boarding' } },
  });

  ctx.rules.places.set(place, 'deny');

  const denied = await ctx.open([reach('morning')], { origin });

  denied.close();
  ctx.clock.advance(1000);
  ctx.rules.places.set(place, 'allow');

  const allowed = await ctx.open([reach('evening')], { origin });

  allowed.close();

  const during = await ctx.readRefused();

  expect(during).toMatchObject([{ origin: place, sinceMs: 0 }]);

  const resumed = await ctx.open([reach('morning')], { origin });

  resumed.close();

  const after = await ctx.readRefused();

  expect(after).toBeEmpty();
});

test('it clears a retired caller’s refusal and preserves the other caller’s refusal', async () => {
  const ctx = await setupTest();
  const actor = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Pilot'));

  const origin = ctx.host.capability(actor, []).origin;
  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };

  ctx.rules.places.set(place, 'deny');

  for (const caller of [origin, ctx.you.origin]) {
    const opened = await ctx.open([{ origin: place, scope }], { origin: caller });

    opened.close();
    ctx.clock.advance(1000);
  }

  const before = await ctx.readRefused();

  expect(before).toHaveLength(2);

  await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, actor.id));

  const after = await ctx.readRefused();

  expect(after).toMatchObject([{ sinceMs: 1000 }]);

  const late = await ctx.open([{ origin: place, scope }], { origin });

  late.close();

  const retried = await ctx.readRefused();

  expect(late.refused).toHaveLength(1);
  expect(retried).toStrictEqual(after);
});

test('it keeps the first refusal when the same caller stops a second trip on the same ticket', async () => {
  const ctx = await setupTest();
  const member = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Passenger'));

  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const actor = { id: 'assistant', label: 'Assistant' };

  ctx.rules.places.set(place, 'deny');

  for (const id of ['owner', member.id]) {
    const origin = {
      ...ctx.host.capability(actor, []).origin,
      cause: [{ type: 'kernel.actor', id }],
    };

    const opened = await ctx.open([{ origin: place, scope }], { origin });

    opened.close();
    ctx.clock.advance(1000);
  }

  await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, member.id));

  const after = await ctx.readRefused();

  expect(after).toMatchObject([{ origin: place, sinceMs: 0 }]);
});

test('it clears a refusal when another trip on the same ticket succeeds for the same caller', async () => {
  const ctx = await setupTest();

  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };

  const travel = async (id: string) => {
    const origin = { ...ctx.you.origin, cause: [{ type: 'ferry.trip', id }] };

    const opened = await ctx.open([{ origin: place, scope }], { origin });

    opened.close();
    ctx.clock.advance(1000);
  };

  ctx.rules.places.set(place, 'deny');

  await travel('first');
  await travel('second');

  const before = await ctx.readRefused();

  expect(before).toMatchObject([{ sinceMs: 0 }]);

  ctx.rules.places.set(place, 'allow');

  await travel('third');

  const after = await ctx.readRefused();

  expect(after).toBeEmpty();
});

test('it does not report a stopped trip as a refused place', async () => {
  const ctx = await setupTest();
  const member = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Passenger'));

  const cause = [{ type: 'kernel.actor', id: member.id }];
  const ticket = ctx.capability([], { cause });
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };

  await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, member.id));

  const late = await ctx.open([{ origin: 'https://north.example', scope }], {
    origin: ticket.origin,
  });

  late.close();

  const refused = await ctx.readRefused();

  expect(late.refused).toHaveLength(1);
  expect(refused).toBeEmpty();
});

test('it does not list a refusal from a request that arrived cancelled', async () => {
  const ctx = await setupTest();

  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };

  ctx.rules.places.set(place, 'deny');

  const late = await ctx.open([{ origin: place, scope }], {
    origin: ctx.you.origin,
    signal: AbortSignal.abort(),
  });

  late.close();

  const refused = await ctx.readRefused();

  expect(late.refused).toHaveLength(1);
  expect(refused).toBeEmpty();
});

test('it checks the stored stop before reporting a refusal after a restart', async () => {
  const ctx = await setupTest();
  const member = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Passenger'));

  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const reaches = [{ origin: 'https://north.example', scope }];

  await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, member.id));

  const host = await ctx.restartRadio();

  const you = host.capability();
  const origin = { ...you.origin, cause: [{ type: 'kernel.actor', id: member.id }] };

  const late = await ctx.open(reaches, { origin });

  late.close();

  const status = await you.act('kernel.status', {});

  expect(late.refused).toHaveLength(1);
  expect(status).toMatchObject({ kind: 'done', value: { refusedPlaces: [] } });
});

test('it keeps a refusal through cancellation before the rule check and clears it after success', async () => {
  const ctx = await setupTest();

  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const reaches = [{ origin: place, scope }];
  const origin = ctx.you.origin;

  ctx.rules.places.set(place, 'deny');

  const first = await ctx.open(reaches, { origin });

  first.close();
  ctx.rules.places.set(place, 'allow');

  const late = await ctx.open(reaches, { origin, signal: AbortSignal.abort() });

  late.close();

  const during = await ctx.readRefused();
  const current = await ctx.open(reaches, { origin });

  current.close();

  const after = await ctx.readRefused();

  expect(during).toMatchObject([{ sinceMs: 0, reason: 'the test says so' }]);
  expect(after).toBeEmpty();
});

test('it keeps a refusal through cancellation during the rule check and clears it after success', async () => {
  const ctx = await setupTest();

  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const reaches = [{ origin: place, scope }];
  const origin = ctx.you.origin;

  ctx.rules.places.set(place, 'deny');

  const first = await ctx.open(reaches, { origin });

  first.close();
  ctx.rules.places.set(place, 'allow');

  const stop = new AbortController();

  ctx.rules.onReach = () => {
    stop.abort();
  };

  const late = await ctx.open(reaches, { origin, signal: stop.signal });

  late.close();

  const during = await ctx.readRefused();

  delete ctx.rules.onReach;

  const current = await ctx.open(reaches, { origin });

  current.close();

  const after = await ctx.readRefused();

  expect(during).toMatchObject([{ sinceMs: 0, reason: 'the test says so' }]);
  expect(after).toBeEmpty();
});

test('it keeps a refusal if the cause stops between judging and recording an allowance', async () => {
  const ctx = await setupTest();
  const actor = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Passenger'));

  const cause = [{ type: 'kernel.actor', id: actor.id }];
  const ticket = ctx.capability([], { cause });
  const place = 'https://north.example';
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const reaches = [{ origin: place, scope }];

  ctx.rules.places.set(place, 'deny');

  const first = await ctx.open(reaches, { origin: ctx.you.origin });

  first.close();
  ctx.rules.places.set(place, 'allow');

  const write = ctx.store.withWriteTransaction;

  Object.assign(ctx.store, {
    withWriteTransaction: async (work: Parameters<typeof write>[0]) => {
      Object.assign(ctx.store, { withWriteTransaction: write });

      await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, actor.id));

      return write(work);
    },
  });

  const next = await ctx.open(reaches, { origin: ticket.origin });

  next.close();

  const after = await ctx.readRefused();

  expect(ticket.stopped.aborted).toBeTrue();
  expect(ctx.over.signal.aborted).toBeFalse();
  expect(after).toMatchObject([{ origin: place, sinceMs: 0 }]);
});

test('it keeps the current place when it records a stopped trip’s refusal after a restart', async () => {
  const ctx = await setupTest();
  const member = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Passenger'));

  await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, member.id));

  const host = await ctx.restartRadio();

  const you = host.capability();
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const place = 'https://north.example';

  ctx.rules.places.set(place, 'deny');

  const first = await ctx.open([{ origin: place, scope }], { origin: you.origin });

  first.close();

  const origin = { ...you.origin, cause: [{ type: 'kernel.actor', id: member.id }] };

  const opened = await ctx.open([{ origin: 'https://south.example', scope }], { origin });

  opened.close();

  const status = await you.act('kernel.status', {});

  expect(opened.refused).toHaveLength(1);

  expect(status).toMatchObject({
    kind: 'done',
    value: { refusedPlaces: [{ origin: place, sinceMs: 0 }] },
  });
});

test('it keeps the current place when writing a stopped trip’s refusal fails after a restart', async () => {
  const ctx = await setupTest();
  const member = await ctx.host.writePorts((wired) => ctx.ports.createActor(wired, 'Passenger'));

  await ctx.host.writePorts((wired) => ctx.ports.retireActor(wired, member.id));

  const host = await ctx.restartRadio();

  const you = host.capability();
  const scope = { uses: [{ type: 'ferry.ticket', id: 'morning' }], input: {} };
  const place = 'https://north.example';

  ctx.rules.places.set(place, 'deny');

  const first = await ctx.open([{ origin: place, scope }], { origin: you.origin });

  first.close();

  const origin = { ...you.origin, cause: [{ type: 'kernel.actor', id: member.id }] };
  const write = host.store.withWriteTransaction;

  Object.assign(host.store, {
    withWriteTransaction: () => {
      Object.assign(host.store, { withWriteTransaction: write });

      return Promise.reject(new Error('the disk is full'));
    },
  });

  const next = ctx.open([{ origin: 'https://south.example', scope }], { origin });

  await expect(next).rejects.toThrow('the disk is full');

  const status = await you.act('kernel.status', {});

  expect(status).toMatchObject({
    kind: 'done',
    value: { refusedPlaces: [{ origin: place, sinceMs: 0 }] },
  });
});
