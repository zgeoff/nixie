import { expect, expectTypeOf, onTestFinished, spyOn, test } from 'bun:test';
import type { PassNetwork } from '@heynixie/kernel';
import { defineFeature } from '@heynixie/kernel';
import { createTestPassNetwork } from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { search } from '@heynixie/search';
import { secrets } from '@heynixie/secrets';
import { buildKey } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { startTestDistribution } from './start-test-distribution.ts';
import { buildGarden } from './test-utils/build-garden.ts';

// Counts the keyword indexes that the search service of each host opens, and those still open.
function setupTest() {
  const create = search.create;

  const open = new Set<object>();

  const counts = { opened: 0 };
  const failures: Error[] = [];

  const spy = spyOn(search, 'create').mockImplementation((options) => {
    const service = create({
      ...options,
      openKeywordIndex: () => {
        const index = options.openKeywordIndex();

        open.add(index);

        counts.opened += 1;

        return {
          ...index,
          close: () => {
            open.delete(index);
            index.close();
          },
        };
      },
    });

    return {
      ...service,
      close: async () => {
        await service.close();

        const failure = failures.shift();

        if (failure) {
          throw failure;
        }
      },
    };
  });

  onTestFinished(() => {
    spy.mockRestore();
  });

  return { failures, readIndexes: () => ({ hasOpened: counts.opened > 0, open: open.size }) };
}

test('it keeps a message and waits while no reply was queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.note', { words: 'The beans are up' });
  await ctx.advanceTo(3_600_000);

  const messages = await ctx.readMessages();

  // Each message also carries its type under a symbol, which a test can't name.
  const fields = messages.map((message) => Object.fromEntries(Object.entries(message)));

  expect(fields).toStrictEqual([
    {
      id: expect.any(String),
      seq: expect.any(Number),
      type: 'garden.note',
      value: { words: 'The beans are up' },
      atMs: 0,
      wakesAtMs: 0,
      from: { kind: 'feature', name: 'garden' },
      threadID: 'talk',
      sender: 'garden',
      state: 'present',
    },
  ]);
});

test('it reads every message of a thread that holds more than 100', async () => {
  const ctx = await startTestDistribution(buildGarden);

  const words = Array.from({ length: 101 }, (_value, index) => `Note ${String(index)}`);

  await Promise.all(words.map((note) => ctx.owner.act('garden.note', { words: note })));

  const messages = await ctx.readMessages();

  const notes = messages.map((message) => message.value);

  expect(notes).toStrictEqual(words.map((note) => ({ words: note })));
});

test('it answers a question that a feature asks a model once a reply is queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.model.reply({ text: 'Plant leeks.' });

  const advice = await ctx.owner.act('garden.advise', { bed: 'peas' });

  expect(advice).toBe('Plant leeks.');
});

test('it answers a question with no model while no reply was queued', async () => {
  const ctx = await startTestDistribution(buildGarden);
  const advice = await ctx.owner.act('garden.advise', { bed: 'peas' });

  expect(advice).toBe('no-model');
});

test('it runs a tool call of a model turn once a reply is queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.note', { words: 'Water the beans' });

  await ctx.model.reply(
    { toolUses: [{ name: 'garden_water', input: { bed: 'beans' } }] },
    { text: 'Done.' },
  );

  const watered = await ctx.owner.act('garden.watered', {});

  expect(watered).toStrictEqual(['beans']);
});

test('it gives the value of an act, and any outcome of an attempt', async () => {
  const ctx = await startTestDistribution(buildGarden);
  const value = await ctx.assistant.act('garden.water', { bed: 'peas' });
  const outcome = await ctx.owner.attempt('garden.water', { bed: '' });

  expect({ value, outcome }).toStrictEqual({
    value: 'peas',
    outcome: {
      kind: 'invalid',
      issues: [
        {
          code: 'too_small',
          inclusive: true,
          message: expect.any(String),
          minimum: 1,
          origin: 'string',
          path: ['bed'],
        },
      ],
    },
  });
});

test('it types each caller by the operations of the features alone', async () => {
  const ctx = await startTestDistribution(buildGarden);

  type Named =
    | 'garden.water'
    | 'garden.note'
    | 'garden.watered'
    | 'garden.advise'
    | 'garden.sow'
    | 'garden.find';

  expectTypeOf<Parameters<typeof ctx.owner.act>[0]>().toEqualTypeOf<Named>();
  expectTypeOf<Parameters<typeof ctx.assistant.attempt>[0]>().toEqualTypeOf<Named>();
  expectTypeOf<Parameters<typeof ctx.hold>[0]>().toEqualTypeOf<Named>();
});

test('it finds "planting" when a test searches for "plant"', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.sow', { words: 'planting' });

  const found = await ctx.owner.act('garden.find', { words: 'plant' });

  expect(found).toBe(1);
});

test('it closes the search index that a crashed host leaves open, when the test ends', async () => {
  const indexes = setupTest();

  const ctx = await startTestDistribution(buildGarden);

  await ctx.crash();

  // Registered after the helper's own cleanup, so it looks once that has run.
  onTestFinished(() => {
    expect(indexes.readIndexes()).toStrictEqual({ hasOpened: true, open: 0 });
  });
});

test('it closes the search indexes of a start that the kernel refuses', async () => {
  const indexes = setupTest();

  // The kernel keeps this name for itself.
  const reserved = defineFeature<object>()({ name: 'system', subjects: {}, migrations: [] });

  const started = startTestDistribution((given) => ({
    features: [...buildGarden(given).features, reserved.feature({ operations: {} })],
  }));

  await expect(started).rejects.toThrow('system');

  expect(indexes.readIndexes()).toStrictEqual({ hasOpened: true, open: 0 });
});

test('it keeps a write in flight on the services of its own host through a restart', async () => {
  const create = secrets.create;
  const counts = { built: 0 };
  const scrubbedBy: number[] = [];

  const spy = spyOn(secrets, 'create').mockImplementation((options) => {
    const service = create(options);

    counts.built += 1;

    const host = counts.built;

    return {
      ...service,
      scrubPayload: (event) => {
        scrubbedBy.push(host);

        return service.scrubPayload(event);
      },
    };
  });

  onTestFinished(() => {
    spy.mockRestore();
  });

  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await startTestDistribution((given) =>
    buildGarden(given, {
      waitToWater: () => {
        entered.resolve();

        return gate.promise;
      },
    }),
  );

  const write = ctx.kernel.capability().actByName('garden.water', { bed: 'peas' });

  await entered.promise;

  scrubbedBy.length = 0;

  const restarted = ctx.restart();

  gate.resolve();

  await Promise.all([write, restarted]);

  expect(scrubbedBy[0]).toBe(1);
});

test('it scans what a guest sends, with the public key shapes off for a page', async () => {
  const create = sandboxes.create;
  const scans: Parameters<typeof create>[0]['scan'][] = [];

  const spy = spyOn(sandboxes, 'create').mockImplementation((options) => {
    scans.push(options.scan);

    return create(options);
  });

  onTestFinished(() => {
    spy.mockRestore();
  });

  await startTestDistribution(buildGarden);

  const [scan] = scans;

  invariant(scan, 'the sandboxes service was created');

  const request = {
    url: 'https://pages.test/',
    headers: '',
    body: `token=ghp_${buildKey('alphanumeric', 36)}`,
  };

  expect({
    program: scan({ ...request, isPage: false }),
    page: scan({ ...request, isPage: true }),
  }).toStrictEqual({ program: { rule: expect.any(String) }, page: null });
});

test('it holds an operation on a card, which the user answers', async () => {
  const ctx = await startTestDistribution(buildGarden);

  ctx.hold('garden.water');

  await ctx.assistant.attempt('garden.water', { bed: 'peas' });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'a card opened');

  await ctx.answerCard(card, { choice: 'approve' });

  const watered = await ctx.owner.act('garden.watered', {});
  const after = await ctx.readOpenCards();

  expect({ card, watered, after }).toStrictEqual({
    card: {
      operation: 'garden.water',
      expiresAtMs: null,
      description: {
        sentence: 'Water the peas bed',
        fields: [{ label: 'Bed', value: 'peas', edit: { kind: 'text', path: ['bed'] } }],
      },
    },
    watered: ['peas'],
    after: [],
  });
});

test.each(['restart', 'crash'] as const)(
  'it keeps the messages and the store through a %s, on fresh parts',
  async (how) => {
    const ctx = await startTestDistribution(buildGarden, { startsAt: '2031-03-03T09:00:00Z' });

    await ctx.owner.act('garden.note', { words: 'The beans are up' });
    await ctx.owner.act('garden.water', { bed: 'beans' });

    const before = ctx.kernel;

    const kept = await ctx.readMessages();

    await ctx[how]();

    const watered = await ctx.owner.act('garden.watered', {});
    const messages = await ctx.readMessages();

    expect({
      isNewHost: ctx.kernel !== before,
      now: ctx.kernel.clock.now(),
      watered,
      messages: messages.map((message) => Object.fromEntries(Object.entries(message))),
    }).toStrictEqual({
      isNewHost: true,
      now: Date.parse('2031-03-03T09:00:00Z'),
      watered: ['beans'],
      messages: kept.map((message) => Object.fromEntries(Object.entries(message))),
    });
  },
);

test('it takes a queued failure as a reply, whatever its detail says', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.model.reply({ fail: { error: 'unknown', detail: 'the script has no reply left' } });

  const advice = await ctx.owner.act('garden.advise', { bed: 'peas' });

  expect(advice).toBe('failed');
});

test('it fails a test whose model is asked for more replies than were queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.note', { words: 'Water the beans' });

  const replied = ctx.model.reply({
    toolUses: [{ name: 'garden_water', input: { bed: 'beans' } }],
  });

  await expect(replied).rejects.toThrow('queue one with model.reply');
});

test('it lets the user act after release and leaves the earlier card open', async () => {
  const ctx = await startTestDistribution(buildGarden);

  ctx.hold('garden.water');

  await ctx.assistant.attempt('garden.water', { bed: 'beans' });

  ctx.release('garden.water');

  await ctx.owner.act('garden.water', { bed: 'onions' });

  const cards = await ctx.readOpenCards();

  expect({
    open: cards.map((card) => card.operation),
    watered: await ctx.owner.act('garden.watered', {}),
  }).toStrictEqual({ open: ['garden.water'], watered: ['onions'] });
});

test('it waters the bed the user chose on the card', async () => {
  const ctx = await startTestDistribution(buildGarden);

  ctx.hold('garden.water');

  await ctx.assistant.attempt('garden.water', { bed: 'beans' });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'a card opened');

  await ctx.answerCard(card, { choice: 'approve', edits: [{ path: ['bed'], value: 'onions' }] });

  const watered = await ctx.owner.act('garden.watered', {});

  expect(watered).toStrictEqual(['onions']);
});

test('it reports a refused change on an approved card without watering the bed', async () => {
  const ctx = await startTestDistribution(buildGarden);

  ctx.hold('garden.water');

  await ctx.assistant.attempt('garden.water', { bed: 'beans' });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'a card opened');

  const answer = await ctx.answerCard(card, {
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'covered' }],
  });

  const watered = await ctx.owner.act('garden.watered', {});

  expect({ answer, watered }).toStrictEqual({
    answer: {
      kind: 'not-run',
      result: {
        kind: 'refused',
        refusal: 'covered',
        actionID: expect.any(String),
        sentence: 'The bed is covered.',
      },
    },
    watered: [],
  });
});

test('it keeps the supplied network and log across restart and crash', async () => {
  const net = createTestPassNetwork();
  const readings: string[] = [];
  const authenticated: boolean[] = [];
  const origin = 'https://rain.example.test';

  const answerRequest: PassNetwork['fetch'] = (pass, url, init) => {
    authenticated.push(
      new Headers(init?.headers).has('authorization') && init?.secret === undefined,
    );

    return net.network.fetch(pass, url, init);
  };

  net.answers.set(origin, () => new Response('drizzle'));

  const ctx = await startTestDistribution(
    () => {
      const kit = defineFeature<object>()({
        name: 'weather',
        subjects: {},
        migrations: [],
        uses: {
          station: secrets.use({
            type: 'station',
            sites: {
              origins: [origin],
              methods: ['GET'],
              placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
            },
          }),
        },
      });

      const worker = kit.worker({
        name: 'rain',
        everyMs: 60_000,
        reaches: () => [{ origin }],
        work: async (context) => {
          const station = kit.uses.station;

          const saved = await context.write((tx) =>
            station.put(tx, { label: 'Rain gauge', make: { maxLength: 24 } }),
          );

          const reply = await context.network.fetch(`${origin}/today`, {
            signal: context.signal,
            secret: station.seal(saved.ref),
          });

          const reading = await reply.text();
          const socket = await context.network.connect('wss://rain.example.test/live');

          socket.close();
          context.log('weather.report', { reading }, 'info');
        },
      });

      return { features: [kit.feature({ operations: {}, workers: [worker] })] as const };
    },
    {
      network: {
        ...net.network,
        fetch: answerRequest,
      },
      log: (event, fields) => {
        if (event === 'weather.report') {
          readings.push(String(fields?.['reading']));
        }
      },
    },
  );

  await ctx.restart();
  await ctx.crash();

  const sockets = net.sockets.map((socket) => socket.url);

  expect({ requests: net.requests, readings, authenticated, sockets }).toStrictEqual({
    sockets: Array.from({ length: 3 }, () => 'wss://rain.example.test/live'),
    authenticated: [true, true, true],
    requests: [`${origin}/today`, `${origin}/today`, `${origin}/today`],
    readings: ['drizzle', 'drizzle', 'drizzle'],
  });
});

test('it answers a worker on the default test network', async () => {
  const readings: string[] = [];
  const origin = 'https://rain.example.test';

  await startTestDistribution(() => {
    const kit = defineFeature<object>()({ name: 'weather', subjects: {}, migrations: [] });

    const worker = kit.worker({
      name: 'rain',
      everyMs: 60_000,
      reaches: () => [{ origin }],
      work: async (context) => {
        const reply = await context.network.fetch(origin);
        const reading = await reply.text();

        readings.push(reading);
      },
    });

    return { features: [kit.feature({ operations: {}, workers: [worker] })] as const };
  });

  expect(readings).toStrictEqual(['fine']);
});

test('it releases the model script after checking replies at the end of the test', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.model.reply({ text: 'Plant leeks.' }, { text: 'Unused' });
  await ctx.owner.act('garden.advise', { bed: 'peas' });

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(async () => {
    await expect(ctx.model.reply({ text: 'Too late' })).rejects.toThrow(
      'the test model has closed',
    );
  });
});

test.each(['restart', 'crash'] as const)(
  'it lets %s finish settling after the final reply check',
  async (method) => {
    const ctx = await startTestDistribution(buildGarden);

    const pending = ctx[method]();

    const stack = new AsyncDisposableStack();

    onTestFinished(() => stack.disposeAsync());

    stack.defer(async () => {
      await expect(pending).resolves.toBeUndefined();
    });
  },
);

test('it preserves the refused start and the search close failure', async () => {
  const ctx = setupTest();

  const failure = new Error('search close failed');

  ctx.failures.push(failure);

  const reserved = defineFeature<object>()({ name: 'system', subjects: {}, migrations: [] });

  const started = startTestDistribution((given) => ({
    features: [...buildGarden(given).features, reserved.feature({ operations: {} })],
  }));

  await expect(started).rejects.toMatchObject({
    errors: [expect.objectContaining({ message: expect.stringContaining('system') }), failure],
  });
});

test('it releases later indexes and the model when a crashed search fails to close', async () => {
  const ctx = setupTest();

  const failure = new Error('search close failed');

  ctx.failures.push(failure);

  // Catch the hook's rejection so Bun runs the checks registered after it.
  const cleanup = await import('./make-close-distribution.ts');

  const makeClose = cleanup.makeCloseDistribution;
  const errors: unknown[] = [];

  const spy = spyOn(cleanup, 'makeCloseDistribution').mockImplementation((searches, closeModel) => {
    const close = makeClose(searches, closeModel);

    return async () => {
      try {
        await close();
      } catch (error) {
        errors.push(error);
      }
    };
  });

  onTestFinished(() => {
    spy.mockRestore();
  });

  const distribution = await startTestDistribution(buildGarden);

  await distribution.crash();
  await distribution.crash();

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(async () => {
    expect(errors).toStrictEqual([failure]);
    expect(ctx.readIndexes()).toStrictEqual({ hasOpened: true, open: 0 });

    await expect(distribution.model.reply({ text: 'Too late' })).rejects.toThrow(
      'the test model has closed',
    );
  });
});
