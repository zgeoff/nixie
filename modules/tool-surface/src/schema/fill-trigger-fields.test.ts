import { expect, test } from 'bun:test';
import { buildToolStep, createSurfaceHost } from '@heynixie/agent/test-utils';
import { defineFeature, done, field } from '@heynixie/kernel';
import type { Feature, Scope } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { ThreadsService, TriggerListing } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { createToolSurface } from '../create-tool-surface.ts';
import { fillTriggerFields } from './fill-trigger-fields.ts';

interface HomeScope extends Scope {
  readonly name: 'home';
  readonly tables: object;
  readonly subjects: never;
}

interface BellScope extends Scope {
  readonly name: 'bell';
  readonly tables: object;
  readonly subjects: never;
}

interface AlarmScope extends Scope {
  readonly name: 'alarm';
  readonly tables: object;
  readonly subjects: never;
}

interface TideScope extends Scope {
  readonly name: 'tide';
  readonly tables: object;
  readonly subjects: never;
}

async function setupTest() {
  const planned: unknown[] = [];

  const plain = {
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Plan something.', fields: [] }),
  };

  // The column of the home kind in the capabilities table.
  const column = ['home.plan', 'bell.rang', 'alarm.set', 'tide.turned'];

  // A feature that runs threads, with a tool that takes what to wait for and gives it back, and three
  // sources of triggers: one with a time in its match, and one whose match names its time and holds
  // itself. Each start takes fresh ones.
  const buildAll = (left: readonly ('bell' | 'alarm')[]) => {
    const homeKit = defineFeature<object>()({
      name: 'home',
      subjects: {},
      migrations: [],
      uses: {
        threads: threads.messages.use({}),
        work: threads.runners.use<HomeScope>({ slots: 1, runStep: () => Promise.resolve() }),
      },
    });

    const plan = homeKit.operation({
      ...plain,
      description: 'Plans something for when a trigger fires.',
      input: z.strictObject({ when: field.trigger().describe('What to wait for.') }),
      output: z.strictObject({ when: field.trigger() }),
      apply: (_tx, input) => {
        planned.push(input.when);

        return done({ when: input.when });
      },
    });

    const rang = threads.messages.type({ value: z.object({}) });
    const went = threads.messages.type({ value: z.object({}) });
    const turned = threads.messages.type({ value: z.object({}) });

    const bellOffers = {
      rang: {
        description: 'The doorbell rings.',
        match: z.object({}),
        whileRunning: 'count',
        message: rang,
      },
    } as const;

    const alarmOffers = {
      set: {
        description: 'An alarm goes off.',
        match: z.object({ atMs: field.time().describe('When it goes off.') }),
        whileRunning: 'count',
        message: went,
      },
    } as const;

    const tideMatch = z.object({
      atMs: field.time().describe('When it turns.').meta({ id: 'turnAt' }),
      get next() {
        return tideMatch.optional();
      },
    });

    const tideOffers = {
      turned: {
        description: 'The tide turns.',
        match: tideMatch,
        whileRunning: 'count',
        message: turned,
      },
    } as const;

    const bell = defineFeature<object>()({
      name: 'bell',
      subjects: {},
      migrations: [],
      uses: {
        threads: threads.messages.use({ rang }),
        triggers: threads.triggers.offer<BellScope, typeof bellOffers>({ offers: bellOffers }),
      },
    });

    const alarm = defineFeature<object>()({
      name: 'alarm',
      subjects: {},
      migrations: [],
      uses: {
        threads: threads.messages.use({ went }),
        triggers: threads.triggers.offer<AlarmScope, typeof alarmOffers>({ offers: alarmOffers }),
      },
    });

    const tide = defineFeature<object>()({
      name: 'tide',
      subjects: {},
      migrations: [],
      uses: {
        threads: threads.messages.use({ turned }),
        triggers: threads.triggers.offer<TideScope, typeof tideOffers>({ offers: tideOffers }),
      },
    });

    const home = homeKit.feature({ operations: { 'home.plan': plan } });

    const features: Feature[] = [
      home,
      ...(left.includes('bell') ? [] : [bell.feature({ operations: {} })]),
      ...(left.includes('alarm') ? [] : [alarm.feature({ operations: {} })]),
      tide.feature({ operations: {} }),
    ];

    const service: ThreadsService = threads.create({
      actorID: 'assistant',
      userID: 'user',
      operationsFor: (kind) => (kind === 'home' ? column : []),
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'home' },
    });

    return { homeKit, home, features, service };
  };

  const parts = buildAll([]);

  const first = await startTestHost({
    features: parts.features,
    services: [parts.service],
    actors: [
      { id: 'user', label: 'User' },
      { id: 'assistant', label: 'Assistant' },
    ],
    startMs: Date.UTC(2031, 1, 3),
  });

  const running = { host: first, parts };

  await first.write(parts.home, (tx) =>
    parts.homeKit.uses.work.open(tx.wired, { id: 'home/1', cause: [] }),
  );

  // What each thread may wait for, as threads read it last.
  const listed = new Map<string, readonly TriggerListing[]>();

  const surface = createToolSurface(
    createSurfaceHost({ host: first.host, zone: 'Australia/Sydney' }),
    {
      startsLoaded: 'all',
      threadNames: (_wired, threadID) => Promise.resolve({ other: threadID, sources: [] }),
      ownerName: 'your human',
      triggers: (_wired, threadID) => Promise.resolve(listed.get(threadID) ?? []),
      log: () => {},
    },
  );

  const openTools = (host: typeof first) =>
    surface.forStep(
      buildToolStep({ threadID: 'home/1', capability: host.capability(['home.plan']) }),
    );

  const tools = openTools(first);

  const readPlanSpec = async () => {
    const now = openTools(running.host);

    const list = await running.host.host.readPorts((wired) =>
      now.readTools({ wired, canLoad: false, carried: [] }),
    );

    return list.loaded.find((one) => one.name === 'home_plan');
  };

  return {
    planned,
    readTriggers: async () => {
      const triggers = await running.host.read(running.parts.home, (tx) =>
        running.parts.service.readTriggers(tx.wired, 'home/1'),
      );

      listed.set('home/1', triggers);
    },
    readWhen: async () => {
      const spec = await readPlanSpec();

      const properties = spec?.inputSchema['properties'];

      return isRecord(properties) ? properties['when'] : null;
    },
    readNamedParts: async () => {
      const spec = await readPlanSpec();

      return spec?.inputSchema['$defs'] ?? null;
    },
    restartWithout: async (left: readonly ('bell' | 'alarm')[]) => {
      const next = buildAll(left);

      running.host = await running.host.restart(next.features, [next.service]);

      running.parts = next;
    },
    plan: (input: unknown) =>
      tools.use({
        toolUseID: 'use-1',
        name: 'home_plan',
        input,
        threadID: 'home/1',
        seen: [],
        seenItems: [],
        loaded: null,
        signal: new AbortController().signal,
      }),
  };
}

test('it offers what the caller may wait for now, and drops what has gone', async () => {
  const ctx = await setupTest();

  await ctx.readTriggers();

  const before = await ctx.readWhen();

  await ctx.restartWithout(['bell']);
  await ctx.readTriggers();

  const after = await ctx.readWhen();

  expect({ before, after }).toStrictEqual({
    before: {
      description: 'What to wait for.',
      anyOf: [
        {
          type: 'object',
          description: 'The doorbell rings.',
          properties: { on: { const: 'bell.rang' }, match: { type: 'object', properties: {} } },
          required: ['on', 'match'],
          additionalProperties: false,
        },
        {
          type: 'object',
          description: 'An alarm goes off.',
          properties: {
            on: { const: 'alarm.set' },
            match: {
              type: 'object',
              properties: {
                atMs: {
                  type: 'string',
                  description:
                    "When it goes off. Write it as an ISO 8601 date and time, such as 2027-01-01T09:00, read in the user's zone, or with a UTC offset, such as 2027-01-01T09:00+00:00.",
                },
              },
              required: ['atMs'],
            },
          },
          required: ['on', 'match'],
          additionalProperties: false,
        },
        {
          type: 'object',
          description: 'The tide turns.',
          properties: {
            on: { const: 'tide.turned' },
            match: {
              type: 'object',
              properties: {
                atMs: { $ref: '#/$defs/trigger:tide.turned:turnAt' },
                next: { $ref: '#/$defs/trigger:tide.turned' },
              },
              required: ['atMs'],
            },
          },
          required: ['on', 'match'],
          additionalProperties: false,
        },
      ],
    },
    after: {
      description: 'What to wait for.',
      anyOf: [
        {
          type: 'object',
          description: 'An alarm goes off.',
          properties: {
            on: { const: 'alarm.set' },
            match: {
              type: 'object',
              properties: {
                atMs: {
                  type: 'string',
                  description:
                    "When it goes off. Write it as an ISO 8601 date and time, such as 2027-01-01T09:00, read in the user's zone, or with a UTC offset, such as 2027-01-01T09:00+00:00.",
                },
              },
              required: ['atMs'],
            },
          },
          required: ['on', 'match'],
          additionalProperties: false,
        },
        {
          type: 'object',
          description: 'The tide turns.',
          properties: {
            on: { const: 'tide.turned' },
            match: {
              type: 'object',
              properties: {
                atMs: { $ref: '#/$defs/trigger:tide.turned:turnAt' },
                next: { $ref: '#/$defs/trigger:tide.turned' },
              },
              required: ['atMs'],
            },
          },
          required: ['on', 'match'],
          additionalProperties: false,
        },
      ],
    },
  });
});

test('it reads a time inside a match as it reads any other', async () => {
  const ctx = await setupTest();

  await ctx.readTriggers();

  const outcome = await ctx.plan({
    when: { on: 'alarm.set', match: { atMs: '2031-02-04T09:00' } },
  });

  expect({ planned: ctx.planned, isError: outcome.isError, text: outcome.text }).toStrictEqual({
    planned: [{ on: 'alarm.set', match: { atMs: Date.UTC(2031, 1, 3, 22) } }],
    isError: false,
    text: expect.stringContaining('2031-02-04T09:00:00+11:00 (Tuesday)'),
  });
});

test('it reads a named time inside a match, and one in a match that holds itself, as it reads any other', async () => {
  const ctx = await setupTest();

  await ctx.readTriggers();

  const outcome = await ctx.plan({
    when: {
      on: 'tide.turned',
      match: { atMs: '2031-02-04T09:00', next: { atMs: '2031-02-05T09:00' } },
    },
  });

  expect({ planned: ctx.planned, isError: outcome.isError }).toStrictEqual({
    planned: [
      {
        on: 'tide.turned',
        match: { atMs: Date.UTC(2031, 1, 3, 22), next: { atMs: Date.UTC(2031, 1, 4, 22) } },
      },
    ],
    isError: false,
  });
});

test("it shows the named parts of a match beside the tool's own, under the trigger's name", async () => {
  const ctx = await setupTest();

  await ctx.readTriggers();

  const time = {
    type: 'string',
    description:
      "When it turns. Write it as an ISO 8601 date and time, such as 2027-01-01T09:00, read in the user's zone, or with a UTC offset, such as 2027-01-01T09:00+00:00.",
  };

  const named = await ctx.readNamedParts();

  expect(named).toStrictEqual({
    __schema0: expect.any(Object),
    'trigger:tide.turned': {
      type: 'object',
      properties: {
        atMs: { $ref: '#/$defs/trigger:tide.turned:turnAt' },
        next: { $ref: '#/$defs/trigger:tide.turned' },
      },
      required: ['atMs'],
    },
    'trigger:tide.turned:turnAt': time,
  });
});

test('it reads a match by the trigger it names, so a time in another trigger stays as written', async () => {
  const ctx = await setupTest();

  await ctx.readTriggers();

  const outcome = await ctx.plan({
    when: { on: 'bell.rang', match: { atMs: '2031-02-04T09:00' } },
  });

  expect({ planned: ctx.planned, isError: outcome.isError }).toStrictEqual({
    planned: [{ on: 'bell.rang', match: { atMs: '2031-02-04T09:00' } }],
    isError: false,
  });
});

test('it takes any trigger by name in a trigger field while the caller has nothing to wait for', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.plan({ when: { on: 'bell.rang', match: {} } });

  expect({ planned: ctx.planned, isError: outcome.isError }).toStrictEqual({
    planned: [{ on: 'bell.rang', match: {} }],
    isError: false,
  });
});

test.each(['const', 'enum', 'default', 'examples'])(
  '#fillTriggerFields leaves a value under %s as it is, though it looks like a trigger field',
  (keyword) => {
    const schema = {
      type: 'object',
      properties: { mode: { [keyword]: [{ field: 'trigger' }] } },
    };

    const filled = fillTriggerFields(schema, [
      { on: 'bell.rang', description: 'The doorbell rings.', match: {} },
    ]);

    expect(filled).toStrictEqual({
      type: 'object',
      properties: { mode: { [keyword]: [{ field: 'trigger' }] } },
    });
  },
);

test.each(['const', 'enum', 'default', 'examples'])(
  '#fillTriggerFields fills a trigger field whose property is named %s',
  (name) => {
    const schema = { type: 'object', properties: { [name]: { field: 'trigger' } } };

    const filled = fillTriggerFields(schema, [
      { on: 'bell.rang', description: 'The doorbell rings.', match: {} },
    ]);

    expect(filled).toStrictEqual({
      type: 'object',
      properties: {
        [name]: {
          anyOf: [
            {
              type: 'object',
              description: 'The doorbell rings.',
              properties: { on: { const: 'bell.rang' }, match: {} },
              required: ['on', 'match'],
              additionalProperties: false,
            },
          ],
        },
      },
    });
  },
);

test("#fillTriggerFields keeps the tool's own named part when a match's part would take its name", () => {
  const schema = {
    type: 'object',
    properties: {
      label: { $ref: '#/$defs/trigger:tide.turned:at' },
      when: { field: 'trigger' },
    },
    $defs: { 'trigger:tide.turned:at': { type: 'number' } },
  };

  const filled = fillTriggerFields(schema, [
    {
      on: 'tide.turned',
      description: 'The tide turns.',
      match: {
        type: 'object',
        properties: { at: { $ref: '#/$defs/at' } },
        $defs: { at: { type: 'string', field: 'time' } },
      },
    },
  ]);

  expect(filled).toStrictEqual({
    type: 'object',
    properties: {
      label: { $ref: '#/$defs/trigger:tide.turned:at' },
      when: {
        anyOf: [
          {
            type: 'object',
            description: 'The tide turns.',
            properties: {
              on: { const: 'tide.turned' },
              match: {
                type: 'object',
                properties: { at: { $ref: '#/$defs/trigger-2:tide.turned:at' } },
              },
            },
            required: ['on', 'match'],
            additionalProperties: false,
          },
        ],
      },
    },
    $defs: {
      'trigger:tide.turned:at': { type: 'number' },
      'trigger-2:tide.turned:at': { type: 'string', field: 'time' },
    },
  });
});
