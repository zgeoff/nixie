import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { JsonObject } from '../../core-tier/types.ts';
import { buildTestFerry } from '../../test-utils/build-test-ferry.ts';
import type { Harbour } from '../../test-utils/build-test-ferry.ts';
import { createTestPassNetwork } from '../../test-utils/create-test-pass-network.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { ProbeContext } from '../../types.ts';

async function setupTest() {
  const looks: (() => Promise<string>)[] = [];
  const net = createTestPassNetwork();
  const reached: string[] = [];

  // Looks at each place in turn, and keeps what became of it.
  const lookAt = async (context: Omit<ProbeContext, 'read'>, urls: readonly string[]) => {
    for (const url of urls) {
      try {
        await context.network.fetch(url);

        reached.push(`reached ${url}`);
      } catch (error) {
        const name = error instanceof Error ? error.name : 'no error';

        reached.push(`${name} ${url}`);
      }
    }
  };

  const harbour: Harbour = {
    places: new Map([['tide.example', { destinations: [{ kind: 'host', id: 'tide.example' }] }]]),
    cross: async (_route, context) => {
      await context.checkDestination('https://moved.example/tickets');

      throw new Error('the line dropped');
    },
    look: async (_route, context) => {
      await lookAt(context, [
        'https://tide.example/tickets',
        'https://moved.example/tickets',
        'https://other.example/tickets',
      ]);

      return 'landed';
    },
    crossings: [],
  };

  const rulings = new Map<string, 'ask' | 'deny'>();

  // Writes each ruling as an older nixie did, with no contacts.
  const older = { isOlder: false };

  const testHost = await startTestHost({
    features: [buildTestFerry(harbour)],
    network: net.network,
    workers: 'running',
    scrubPayload: (event): JsonObject => {
      if (!older.isOlder || event.kind !== 'kernel.action-ruled') {
        return event.payload;
      }

      const { contacts: _contacts, ...kept } = event.payload;

      return kept;
    },
    policy: (_wired, input) => {
      const [ruling] = input.impact.destinations.flatMap((place) => rulings.get(place.id) ?? []);

      return Promise.resolve({
        kind: ruling ?? 'allow',
        reason: { text: 'as the test says', credits: [] },
      });
    },
  });

  return {
    ...testHost,
    harbour,
    looks,
    net,
    reached,
    rulings,
    older,
    features: () => [buildTestFerry(harbour)],

    // Crosses, and loses the answer.
    cross: async () => {
      const crossed = await testHost.capability().act('ferry.cross', { route: 'tide.example' });

      await waitForQuiet();

      invariant(crossed.kind === 'sending', crossed.kind);

      return crossed.actionID;
    },
  };
}

test('it lets a probe look at the places its attempt was allowed, after a restart too, and at no other', async () => {
  const ctx = await setupTest();

  await ctx.cross();
  await ctx.crash(ctx.features());

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.reached).toStrictEqual([
    'reached https://tide.example/tickets',
    'reached https://moved.example/tickets',
    'PlaceRefusedError https://other.example/tickets',
  ]);
});

test('it keeps a probe from a place that a rule denies since, and from none that a rule asks about', async () => {
  const ctx = await setupTest();

  await ctx.cross();

  ctx.rulings.set('tide.example', 'deny');
  ctx.rulings.set('moved.example', 'ask');
  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.reached).toStrictEqual([
    'PlaceRefusedError https://tide.example/tickets',
    'reached https://moved.example/tickets',
    'PlaceRefusedError https://other.example/tickets',
  ]);
});

test('it lets a probe read a reply past the time limit while its bytes keep coming', async () => {
  const ctx = await setupTest();

  const bytes = new TransformStream<Uint8Array, Uint8Array>();

  const writer = bytes.writable.getWriter();
  const read: string[] = [];

  ctx.net.answers.set('https://tide.example', () => new Response(bytes.readable));

  ctx.harbour.look = async (_route, context) => {
    const reply = await context.network.fetch('https://tide.example/tickets');
    const text = await reply.text();

    read.push(text);

    return 'landed';
  };

  await ctx.cross();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  for (let part = 0; part < 3; part += 1) {
    ctx.clock.advance(40_000);
    void writer.write(new TextEncoder().encode('row '));

    await waitForQuiet();
  }

  void writer.close();

  await waitForQuiet();

  expect(read).toStrictEqual(['row row row ']);
});

test('it cuts off a probe that is out when its action is forgotten', async () => {
  const ctx = await setupTest();

  ctx.net.answers.set('https://tide.example', 'silent');

  const actionID = await ctx.cross();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  const before = [...ctx.reached];

  await ctx.capability().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  await waitForQuiet();

  expect({ before, after: ctx.reached }).toStrictEqual({
    before: [],
    after: [
      'Error https://tide.example/tickets',
      'PlaceRefusedError https://moved.example/tickets',
      'PlaceRefusedError https://other.example/tickets',
    ],
  });
});

test('it lets the probe of a send from an older store, which kept no list, look at no place', async () => {
  const ctx = await setupTest();

  ctx.older.isOlder = true;

  await ctx.cross();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.reached).toStrictEqual([
    'PlaceRefusedError https://tide.example/tickets',
    'PlaceRefusedError https://moved.example/tickets',
    'PlaceRefusedError https://other.example/tickets',
  ]);
});
