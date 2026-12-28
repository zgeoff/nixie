import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import type { JsonObject } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { checkAttempt } from '../../network/check-attempt.ts';
import type { CheckedAttempt } from '../../network/check-attempt.ts';
import { buildTestFerry } from '../../test-utils/build-test-ferry.ts';
import type { Harbour } from '../../test-utils/build-test-ferry.ts';
import { createTestPassNetwork } from '../../test-utils/create-test-pass-network.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { Answer, DestinationRuling, DirectoryEntry, FeatureNetwork } from '../../types.ts';

async function setupTest() {
  const harbour: Harbour = {
    places: new Map([['north', { contacts: ['https://north.example'] }]]),
    cross: () => Promise.resolve('crossed'),
    look: () => Promise.resolve('unknown'),
    crossings: [],
  };

  const trips = defineFeature<object>()({
    name: 'trips',
    subjects: { trip: { shortIDPrefix: 'trp', forget: 'plain' } },
    migrations: [],
  }).feature({ operations: {} });

  const net = createTestPassNetwork();

  const denied = new Set<string>();

  const asks = { isAsking: false };

  // The actors added beyond the installed ones, which a test can take out of the lookup.
  const added = new Map<string, DirectoryEntry>();

  // Leaves the list of places out of each answer as it is written.
  const damage = { isOn: false };

  // As the rules' consent does, an approval stands against each deny that was there before it.
  const testHost = await startTestHost({
    features: [buildTestFerry(harbour), trips],
    network: net.network,
    workers: 'running',
    findActor: (actorID) => added.get(actorID) ?? { state: 'missing' },
    scrubPayload: (event): JsonObject => {
      if (!damage.isOn || event.kind !== 'kernel.question-answered') {
        return event.payload;
      }

      const { contacts: _contacts, ...kept } = event.payload;

      return kept;
    },
    policy: (_wired, input) => {
      const isApproved = input.check.kind === 'attempt' && input.check.answeredSeq !== null;

      const isDenied =
        !isApproved && input.impact.destinations.some((place) => denied.has(place.id));

      const isAsked =
        asks.isAsking && input.operation === 'ferry.cross' && input.check.kind === 'new';

      const allowed = isAsked ? 'ask' : 'allow';

      return Promise.resolve({
        kind: isDenied ? 'deny' : allowed,
        reason: { text: 'as the test says', credits: [] },
      });
    },
  });

  const you = testHost.capability();

  const readQuestions = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    return listed.value;
  };

  return {
    ...testHost,
    harbour,
    trips,
    net,
    denied,
    asks,
    added,
    damage,
    you,
    readQuestions,

    // Crosses by the north route, and returns how the action stands once nothing moves.
    cross: async () => {
      const crossed = await you.act('ferry.cross', { route: 'north' });

      await waitForQuiet();

      invariant('actionID' in crossed, crossed.kind);

      return crossed.actionID;
    },
    approve: async (edits: Answer['edits'] = []) => {
      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'one card is open and drawn');

      return you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        edits,
        seenDescriptionVersion: question.description.version,
      });
    },

    // Loses the answer of a crossing, stops its work, and chooses "Send it again". A pause holds the
    // next attempt until a second after that word.
    sendAgainAfterStop: async (tripID: string) => {
      const cause = { type: 'trips.trip', id: tripID } as const;
      const cross = harbour.cross;

      harbour.cross = () => Promise.reject(new Error('the radio went quiet'));

      await testHost.capability(undefined, { cause: [cause] }).act('ferry.cross', {
        route: 'north',
      });

      await waitFor(async () => {
        await waitForQuiet();

        testHost.clock.advance(60_000);

        const open = await readQuestions();

        expect(open.map((question) => question.reason.kind)).toStrictEqual(['unknown-send']);
      });

      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'one card is open and drawn');

      harbour.cross = cross;

      await testHost.write(trips, (tx) => tx.stopCause(cause));

      testHost.clock.advance(1000);

      await you.act('kernel.pause', {});

      await you.act('kernel.answer', {
        questionID: question.id,
        choice: 'retry',
        edits: [],
        seenDescriptionVersion: question.description.version,
      });

      testHost.clock.advance(1000);

      await you.act('kernel.resume', {});
    },
  };
}

test('it sends a request to a place the action named', async () => {
  const ctx = await setupTest();

  ctx.harbour.cross = async (_route, context) => {
    const reply = await context.network.fetch('https://north.example/tickets');

    return reply.text();
  };

  await ctx.cross();

  expect(ctx.net.requests).toStrictEqual(['https://north.example/tickets']);
});

test.each([
  ['another site', 'https://south.example/tickets'],
  ['another port', 'https://north.example:8443/tickets'],
  ['plain http', 'http://north.example/tickets'],
  ['a subdomain', 'https://www.north.example/tickets'],
])('it refuses a request to %s, and nothing leaves', async (_name, url) => {
  const ctx = await setupTest();

  ctx.harbour.cross = async (_route, context) => {
    const reply = await context.network.fetch(url);

    return reply.text();
  };

  await ctx.cross();

  const questions = await ctx.readQuestions();

  // The send failed at once, so nobody is asked whether it went.
  expect({ requests: ctx.net.requests, questions, tries: ctx.harbour.crossings }).toStrictEqual({
    requests: [],
    questions: [],
    tries: ['north'],
  });
});

test('it leaves the outcome unknown when a place is refused after an earlier request left', async () => {
  const ctx = await setupTest();

  ctx.harbour.cross = async (_route, context) => {
    await context.network.fetch('https://north.example/tickets');

    const reply = await context.network.fetch('https://south.example/tickets');

    return reply.text();
  };

  await ctx.cross();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  const questions = await ctx.readQuestions();

  expect({
    asked: questions.map((question) => question.reason.kind),
    tries: ctx.harbour.crossings,
  }).toStrictEqual({ asked: ['unknown-send'], tries: ['north'] });
});

test('it lets a reply go on past the time limit while its bytes keep coming', async () => {
  const ctx = await setupTest();

  const bytes = new TransformStream<Uint8Array, Uint8Array>();

  const writer = bytes.writable.getWriter();

  ctx.net.answers.set('https://north.example', () => new Response(bytes.readable));

  ctx.harbour.cross = async (_route, context) => {
    const reply = await context.network.fetch('https://north.example/tickets');

    return reply.text();
  };

  const actionID = await ctx.cross();

  for (let part = 0; part < 6; part += 1) {
    ctx.clock.advance(30_000);
    void writer.write(new TextEncoder().encode('row'));

    await waitForQuiet();
  }

  void writer.close();

  await waitForQuiet();

  const read = await ctx.you.act('kernel.result', { actionID });

  invariant(read.kind === 'done', read.kind);

  expect(read.value.result).toStrictEqual({
    kind: 'done',
    actionID,
    sources: [],
    value: { log: 'rowrowrowrowrowrow' },
  });
});

test.each([
  {
    name: 'makes no request',
    readReply: () => new Promise<string>(() => {}),
  },
  {
    name: 'holds a socket open',
    readReply: async (network: FeatureNetwork) => {
      const socket = await network.connect('wss://north.example/tickets');

      const said: string[] = [];

      for await (const message of socket.messages) {
        said.push(String(message));
      }

      return said.join('');
    },
  },
  {
    name: 'gets a reply that goes silent',
    readReply: async (network: FeatureNetwork) => {
      const reply = await network.fetch('https://north.example/tickets');

      return reply.text();
    },
  },
])('it ends an attempt at the time limit when it $name', async (row) => {
  const ctx = await setupTest();

  const signals: AbortSignal[] = [];

  ctx.net.answers.set(
    'https://north.example',
    () => new Response(new ReadableStream<Uint8Array>({})),
  );

  ctx.harbour.cross = (_route, context) => {
    signals.push(context.signal);

    return row.readReply(context.network);
  };

  await ctx.cross();

  ctx.clock.advance(59_999);

  await waitForQuiet();

  const before = signals.map((signal) => signal.aborted);

  ctx.clock.advance(1);

  await waitForQuiet();

  const after = signals.map((signal) => signal.aborted);

  // the five seconds an attempt gets to wind up, then the minute before its probe
  ctx.clock.advance(5000);

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  const questions = await ctx.readQuestions();

  expect({ before, after, asked: questions.map((one) => one.reason.kind) }).toStrictEqual({
    before: [false],
    after: [true],
    asked: ['unknown-send'],
  });
});

test('it ends an attempt at the time limit when all it does is ask for a place that is refused', async () => {
  const ctx = await setupTest();

  const signals: AbortSignal[] = [];

  ctx.harbour.cross = async (_route, context) => {
    signals.push(context.signal);

    await ctx.clock.sleep(50_000, context.signal);
    await Promise.allSettled([context.network.fetch('https://south.example/tickets')]);

    return new Promise<string>(() => {});
  };

  await ctx.cross();

  ctx.clock.advance(50_000);

  await waitForQuiet();

  ctx.clock.advance(10_000);

  await waitForQuiet();

  expect(signals.map((signal) => signal.aborted)).toStrictEqual([true]);
});

test('it believes a refusal that the feature gives itself after a request', async () => {
  const ctx = await setupTest();

  ctx.harbour.cross = async (_route, context) => {
    await context.network.fetch('https://north.example/tickets');

    throw new SendRefusedError('the ferry is full', { changed: 'nothing' });
  };

  await ctx.cross();

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([]);
});

test('it tries again when a name does not resolve, and goes once it does', async () => {
  const ctx = await setupTest();

  ctx.net.answers.set('https://north.example', 'unresolved');

  ctx.harbour.cross = async (_route, context) => {
    const reply = await context.network.fetch('https://north.example/tickets');

    return reply.text();
  };

  await ctx.cross();

  ctx.net.answers.delete('https://north.example');
  ctx.clock.advance(30_000);

  await waitForQuiet();

  expect({ requests: ctx.net.requests, tries: ctx.harbour.crossings }).toStrictEqual({
    requests: ['https://north.example/tickets'],
    tries: ['north', 'north'],
  });
});

test('it refuses a network that a feature kept past the end of its attempt', async () => {
  const ctx = await setupTest();

  const kept: FeatureNetwork[] = [];

  ctx.harbour.cross = (_route, context) => {
    kept.push(context.network);

    return Promise.resolve('crossed');
  };

  await ctx.cross();

  await expect(kept[0]?.fetch('https://north.example/tickets')).rejects.toMatchObject({
    name: 'PlaceRefusedError',
    place: 'https://north.example',
  });

  expect(ctx.net.requests).toStrictEqual([]);
});

test('it reaches a place that a redirect named only once the rules allowed it', async () => {
  const ctx = await setupTest();

  const seen: (DestinationRuling | string)[] = [];

  ctx.harbour.cross = async (_route, context) => {
    const moved = 'https://south.example/tickets?from=north';

    try {
      await context.network.fetch(moved);
    } catch (error) {
      const name = error instanceof Error ? error.name : 'no error';

      seen.push(name);
    }

    const ruling = await context.checkDestination(moved);

    seen.push(ruling);

    const reply = await context.network.fetch(moved);

    return reply.text();
  };

  await ctx.cross();

  expect({ seen, requests: ctx.net.requests }).toStrictEqual({
    seen: ['PlaceRefusedError', { kind: 'allow', reason: 'as the test says' }],
    requests: ['https://south.example/tickets?from=north'],
  });
});

test.each([
  ['a site that a rule denies', 'https://south.example/tickets', 'as the test says'],
  ['a relative URL', '/tickets', 'the place it found is not a whole URL'],
  [
    'a URL with a sign-in in it',
    'https://robin:pw@north.example/',
    'the place it found has a sign-in in its URL',
  ],
  [
    'an address of another kind',
    'mailto:robin@post.example',
    'the place it found is not a site that nixie can contact',
  ],
])('it stays away from %s that an attempt found', async (_name, found, reason) => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];

  ctx.denied.add('south.example');

  ctx.harbour.cross = async (_route, context) => {
    const ruling = await context.checkDestination(found);

    rulings.push(ruling);

    const reply = await context.network.fetch('https://south.example/tickets');

    return reply.text();
  };

  await ctx.cross();

  expect({ rulings, requests: ctx.net.requests }).toStrictEqual({
    rulings: [{ kind: 'deny', reason }],
    requests: [],
  });
});

test('it opens no site for a person that an attempt found', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];

  ctx.harbour.cross = async (_route, context) => {
    const ruling = await context.checkDestination({ kind: 'address', id: 'robin@south.example' });

    rulings.push(ruling);

    const reply = await context.network.fetch('https://south.example/tickets');

    return reply.text();
  };

  await ctx.cross();

  expect({ rulings, requests: ctx.net.requests }).toStrictEqual({
    rulings: [{ kind: 'allow', reason: 'as the test says' }],
    requests: [],
  });
});

test('it tells a service what an attempt may do, and refuses a copy of its context and one that ended', async () => {
  const ctx = await setupTest();

  const checked: CheckedAttempt[] = [];
  const contexts: object[] = [];

  ctx.harbour.cross = async (_route, context) => {
    contexts.push(context, { ...context });

    await context.checkDestination('https://south.example/tickets');

    checked.push(checkAttempt(context));

    return 'crossed';
  };

  const actionID = await ctx.cross();

  const [made, copied] = contexts;

  invariant(made !== undefined && copied !== undefined, 'the attempt ran');

  expect(checked).toStrictEqual([
    {
      actionID,
      destinations: [{ kind: 'host', id: 'north.example' }],
      contacts: [
        { origin: 'https://north.example', within: null },
        { origin: 'https://south.example', within: null },
      ],
      signal: expect.any(AbortSignal),
    },
  ]);

  expect(() => checkAttempt(made)).toThrowWithMessage(Error, 'the send attempt has ended');

  expect(() => checkAttempt(copied)).toThrowWithMessage(
    Error,
    /not the context of a send attempt/u,
  );
});

test.each([
  ['origin', 'https://south.example', 'https://south.example'],
  ['port', 'https://north.example:8443', 'https://north.example:8443'],
  [
    'range',
    { origin: 'https://north.example', within: '10.0.0.0/8' },
    'https://north.example, at an address in 10.0.0.0/8',
  ],
])(
  'it asks again before it goes to another %s than the approved card named',
  async (_name, contact, named) => {
    const ctx = await setupTest();

    ctx.asks.isAsking = true;

    ctx.harbour.cross = () =>
      Promise.reject(
        new SendRefusedError('the tide is out', { changed: 'nothing', canClear: true }),
      );

    await ctx.cross();
    await ctx.approve();

    await waitForQuiet();

    ctx.harbour.places.set('north', { contacts: [contact] });
    ctx.clock.advance(30_000);

    await waitForQuiet();

    const [question] = await ctx.readQuestions();

    const before = [...ctx.harbour.crossings];

    await ctx.approve();

    await waitForQuiet();

    // The second approval covers the new place, for each attempt after it too.
    ctx.clock.advance(120_000);

    await waitForQuiet();

    expect({
      reason: question?.reason,
      before,
      after: ctx.harbour.crossings,
      open: await ctx.readQuestions(),
    }).toStrictEqual({
      reason: {
        kind: 'ruling',
        reason: {
          text: `it would now contact ${named}, which the card you approved did not name`,
          credits: [],
        },
        sendID: expect.any(String),
      },
      before: ['north'],
      after: ['north', 'north', 'north'],
      open: [],
    });
  },
);

test('it asks again when the approval lists no places', async () => {
  const ctx = await setupTest();

  ctx.asks.isAsking = true;
  ctx.damage.isOn = true;

  await ctx.cross();
  await ctx.approve();

  await waitForQuiet();

  const questions = await ctx.readQuestions();

  expect({
    tries: ctx.harbour.crossings,
    reasons: questions.map((question) => question.reason),
  }).toStrictEqual({
    tries: [],
    reasons: [
      {
        kind: 'ruling',
        reason: {
          text: 'it would now contact https://north.example, which the card you approved did not name',
          credits: [],
        },
        sendID: expect.any(String),
      },
    ],
  });
});

test('it gives up an approved send whose new place a rule denies, with no question', async () => {
  const ctx = await setupTest();

  ctx.asks.isAsking = true;

  ctx.harbour.cross = () =>
    Promise.reject(new SendRefusedError('the tide is out', { changed: 'nothing', canClear: true }));

  await ctx.cross();
  await ctx.approve();

  await waitForQuiet();

  ctx.denied.add('south.example');
  ctx.harbour.places.set('north', { contacts: ['https://south.example'] });
  ctx.clock.advance(30_000);

  await waitForQuiet();

  expect({ tries: ctx.harbour.crossings, open: await ctx.readQuestions() }).toStrictEqual({
    tries: ['north'],
    open: [],
  });
});

test('it approves the places of the action as the user edited it', async () => {
  const ctx = await setupTest();

  ctx.asks.isAsking = true;

  ctx.harbour.places.set('south', { contacts: ['https://south.example'] });

  await ctx.cross();
  await ctx.approve([{ path: ['route'], value: 'south' }]);

  await waitForQuiet();

  const answers = await ctx.readKindPayloads('kernel.question-answered');

  expect({
    crossings: ctx.harbour.crossings,
    open: await ctx.readQuestions(),
    answers,
  }).toStrictEqual({
    crossings: ['south'],
    open: [],
    answers: [
      {
        kind: 'present',
        payload: {
          contacts: [{ origin: 'https://south.example', within: null }],
          inputJSON: '{"route":"south"}',
        },
      },
    ],
  });
});

test('it fails a send whose contact goes bad before a later attempt', async () => {
  const ctx = await setupTest();

  ctx.harbour.cross = () =>
    Promise.reject(new SendRefusedError('the tide is out', { changed: 'nothing', canClear: true }));

  await ctx.cross();

  ctx.harbour.places.set('north', { contacts: ['https://*.north.example'] });
  ctx.clock.advance(30_000);

  await waitFor(async () => {
    const outcomes = await ctx.readKindPayloads('kernel.send-outcome');

    expect(outcomes).toStrictEqual([
      { kind: 'present', payload: { reason: expect.stringContaining('is not a contact') } },
    ]);
  });

  expect(ctx.harbour.crossings).toStrictEqual(['north']);
});

test('it gives no new place to an attempt whose work was stopped while it was out', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];
  const out = Promise.withResolvers<undefined>();
  const landing = Promise.withResolvers<undefined>();
  const cause = { type: 'trips.trip', id: 'trip-1' } as const;

  ctx.harbour.cross = async (_route, context) => {
    out.resolve(undefined);

    await landing.promise;

    const ruling = await context.checkDestination('https://south.example/tickets');

    rulings.push(ruling);

    return 'crossed';
  };

  await ctx.capability(undefined, { cause: [cause] }).act('ferry.cross', { route: 'north' });

  await out.promise;

  await ctx.write(ctx.trips, (tx) => tx.stopCause(cause));

  landing.resolve(undefined);

  await waitForQuiet();

  expect(rulings).toStrictEqual([
    { kind: 'deny', reason: 'the work was stopped, so it goes to no new place' },
  ]);
});

test('it gives no new place to an attempt whose actor the lookup lost while it was out', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];
  const out = Promise.withResolvers<undefined>();
  const landing = Promise.withResolvers<undefined>();
  const helper = { id: 'helper-1', label: 'Fern' };

  ctx.added.set(helper.id, {
    state: 'active',
    actor: helper,
    lifetime: { type: 'trips.trip', id: 'trip-1' },
  });

  ctx.harbour.cross = async (_route, context) => {
    out.resolve(undefined);

    await landing.promise;

    const ruling = await context.checkDestination('https://south.example/tickets');

    rulings.push(ruling);

    return 'crossed';
  };

  await ctx.host.capability(helper, ['ferry.cross']).act('ferry.cross', { route: 'north' });

  await out.promise;

  ctx.added.delete(helper.id);
  landing.resolve(undefined);

  await waitForQuiet();

  expect(rulings).toStrictEqual([
    { kind: 'deny', reason: "nixie can't resolve who asked for it, so it goes to no new place" },
  ]);
});

test('it gives no new place to the attempt of "Send it again" stopped after the clock went back', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];
  const out = Promise.withResolvers<undefined>();
  const landing = Promise.withResolvers<undefined>();

  ctx.harbour.cross = async (_route, context) => {
    out.resolve(undefined);

    await landing.promise;

    const ruling = await context.checkDestination('https://south.example/tickets');

    rulings.push(ruling);

    return 'crossed';
  };

  await ctx.sendAgainAfterStop('trip-1');

  await out.promise;

  ctx.clock.setBack(3_600_000);

  await ctx.write(ctx.trips, (tx) => tx.stopCause({ type: 'trips.trip', id: 'trip-1' }));

  landing.resolve(undefined);

  await waitForQuiet();

  expect(rulings).toStrictEqual([
    { kind: 'deny', reason: 'the work was stopped, so it goes to no new place' },
  ]);
});

test('it lets the attempt of "Send it again" go to a new place after an earlier stop', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];

  ctx.harbour.cross = async (_route, context) => {
    const ruling = await context.checkDestination('https://south.example/tickets');

    rulings.push(ruling);

    return 'crossed';
  };

  await ctx.sendAgainAfterStop('trip-1');

  await waitForQuiet();

  expect(rulings).toStrictEqual([{ kind: 'allow', reason: 'as the test says' }]);
});

test('it refuses a new place that a rule denies to the attempt of "Send it again"', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];

  ctx.denied.add('south.example');

  ctx.harbour.cross = async (_route, context) => {
    const ruling = await context.checkDestination('https://south.example/tickets');

    rulings.push(ruling);

    return 'crossed';
  };

  await ctx.sendAgainAfterStop('trip-1');

  await waitForQuiet();

  expect(rulings).toStrictEqual([{ kind: 'deny', reason: 'as the test says' }]);
});

test('it gives no new place to the attempt of "Send it again" once the work is stopped again', async () => {
  const ctx = await setupTest();

  const rulings: DestinationRuling[] = [];
  const out = Promise.withResolvers<undefined>();
  const landing = Promise.withResolvers<undefined>();
  const cause = { type: 'trips.trip', id: 'trip-1' } as const;

  ctx.harbour.cross = async (_route, context) => {
    out.resolve(undefined);

    await landing.promise;

    const ruling = await context.checkDestination('https://south.example/tickets');

    rulings.push(ruling);

    return 'crossed';
  };

  await ctx.sendAgainAfterStop('trip-1');

  await out.promise;

  await ctx.write(ctx.trips, (tx) => tx.stopCause(cause));

  landing.resolve(undefined);

  await waitForQuiet();

  expect(rulings).toStrictEqual([
    { kind: 'deny', reason: 'the work was stopped, so it goes to no new place' },
  ]);
});

test.each([
  ['any site', 'any'],
  ['no site', []],
] as const)(
  'it sends an action that contacts %s, with a network that reaches nothing',
  async (_name, contacts) => {
    const ctx = await setupTest();

    const refused: string[] = [];

    ctx.harbour.places.set('north', { contacts });

    ctx.harbour.cross = async (_route, context) => {
      try {
        await context.network.fetch('https://north.example/tickets');
      } catch (error) {
        const name = error instanceof Error ? error.name : 'no error';

        refused.push(name);
      }

      return 'crossed';
    };

    const actionID = await ctx.cross();
    const read = await ctx.you.act('kernel.result', { actionID });

    expect({
      refused,
      requests: ctx.net.requests,
      state: read.kind === 'done' && read.value.result?.kind,
    }).toStrictEqual({ refused: ['PlaceRefusedError'], requests: [], state: 'done' });
  },
);

test('it sends nothing when the feature finds that it would reach other people than the rules let it', async () => {
  const ctx = await setupTest();

  ctx.harbour.places.set('north', {
    destinations: [{ kind: 'address', id: 'robin@north.example' }],
    contacts: ['https://north.example'],
  });

  ctx.harbour.cross = async (_route, context) => {
    const listed = ['robin@north.example', 'wren@north.example'];

    const allowed = new Set(context.destinations.map((place) => place.id));

    if (listed.some((id) => !allowed.has(id))) {
      throw new SendRefusedError('the list reaches people that you did not approve', {
        changed: 'nothing',
      });
    }

    const reply = await context.network.fetch('https://north.example/tickets');

    return reply.text();
  };

  await ctx.cross();

  const questions = await ctx.readQuestions();

  expect({ questions, requests: ctx.net.requests, tries: ctx.harbour.crossings }).toStrictEqual({
    questions: [],
    requests: [],
    tries: ['north'],
  });
});
