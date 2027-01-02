import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { allowAll } from '../authoring/allow-all.ts';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildSubjectsService } from '../test-utils/build-subjects-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Feature, HostPlan, Policy, PolicyInput, Service } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string; name: string };
}

async function setupTest(
  policy: Policy = allowAll,
  services: readonly Service[] = [],
  upgrade?: NonNullable<HostPlan<readonly Feature[]>['upgrade']>,
) {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('bed_id', 'text', (column) => column.primaryKey())
            .addColumn('name', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const prepared: string[] = [];
  const preparedFor: unknown[] = [];

  const plant = kit.operation({
    description: 'Plants a new bed.',
    content: ['name'],
    input: z.object({ name: z.string().min(1) }),
    output: z.object({ bedID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant a bed named ${input.name}.`, fields: [] }),
    prepare: (input, context) => {
      prepared.push(input.name);
      preparedFor.push(context.action);

      return Promise.resolve(undefined);
    },
    apply: async (tx, input) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.bed-planted',
        subject: bed,

        payload: { name: input.name },
      });

      if (input.name === 'thrower') {
        throw new Error('the trowel broke');
      }

      return done({ bedID: bed.id });
    },
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-planted'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      const name = z.object({ name: z.string() }).parse(event.data).name;

      await db.insertInto('garden_beds').values({ bed_id: event.subject.id, name }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
    },
  });

  const garden = kit.feature({ operations: { 'garden.plant': plant }, projections: [beds] });

  const testHost = await startTestHost({
    features: [garden],
    ...(upgrade === undefined ? {} : { upgrade }),
    policy,
    services: [buildSubjectsService('agent', ['thread']), ...services],
  });

  return {
    ...testHost,
    prepared,
    preparedFor,
    plant: (name: unknown) => testHost.capability().actByName('garden.plant', { name }),
    readBedNames: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_beds').select('name').orderBy('name').execute();

        return rows.map((row) => row.name);
      }),
  };
}

test('it expires an incompatible approval on upgrade and leaves another open', async () => {
  let upgrade = false;

  const ctx = await setupTest(
    (_wired, input) =>
      input.operation === 'garden.plant'
        ? Promise.resolve({ kind: 'ask', reason: { text: 'Ask about the bed.', credits: [] } })
        : allowAll(),
    [],
    async (_wired, expire) => {
      if (upgrade) {
        await expire(
          ['garden.plant'],
          (_operation, input) => z.object({ name: z.literal('north') }).safeParse(input).success,
        );
      }
    },
  );

  const north = await ctx.plant('north');
  const south = await ctx.plant('south');

  upgrade = true;

  const next = await ctx.restart();
  const questions = await next.capability().act('kernel.questions', { state: 'open' });

  invariant(north.kind === 'asked' && south.kind === 'asked');

  expect(questions).toMatchObject({ kind: 'done', value: [{ actionID: south.actionID }] });
});

test('it runs the distribution upgrade in a wired write before serving requests', async () => {
  const kit = defineFeature<object>()({
    name: 'orchard',
    subjects: { plot: { shortIDPrefix: 'plt', forget: 'plain' } },
    migrations: [],
  });

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'upgrade',
        version: 1,
        kinds: ['orchard.upgraded'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const upgrade = kit.port(async (tx) => {
    await tx.append({
      kind: 'orchard.upgraded',
      subject: tx.newSubject('orchard.plot'),
      payload: { area: 44 },
    });
  });

  const host = await startTestHost({ features: [feature], upgrade });
  const changes = await host.readKindPayloads('orchard.upgraded');

  expect(changes).toStrictEqual([{ kind: 'present', payload: { area: 44 } }]);
});

test('#act runs an allowed operation and projects its event', async () => {
  const ctx = await setupTest();
  const result = await ctx.plant('north');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { bedID: expect.any(String) },
    sources: [{ type: 'garden.bed', id: expect.any(String) }],
    changed: 'north',
  });
});

test('#act leaves the bed an allowed operation planted in the feature tables', async () => {
  const ctx = await setupTest();

  await ctx.plant('north');

  const beds = await ctx.readBedNames();

  expect(beds).toStrictEqual(['north']);
});

test('#act denies an operation the policy denies, and never prepares or applies it', async () => {
  const ctx = await setupTest(() =>
    Promise.resolve({ kind: 'deny', reason: { text: 'no planting today', credits: [] } }),
  );

  const result = await ctx.plant('north');
  const beds = await ctx.readBedNames();

  expect({ result, prepared: ctx.prepared, beds }).toStrictEqual({
    result: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'no planting today', credits: [] },
    },
    prepared: [],
    beds: [],
  });
});

test('#act returns invalid for input the schema refuses, and writes nothing', async () => {
  const ctx = await setupTest();
  const result = await ctx.plant('');
  const beds = await ctx.readBedNames();

  expect({ result, beds }).toStrictEqual({
    result: {
      kind: 'invalid',
      issues: [
        {
          path: ['name'],
          message: expect.any(String),
          code: 'too_small',
          origin: 'string',
          minimum: 1,
          inclusive: true,
        },
      ],
    },
    beds: [],
  });
});

test('#act returns unreachable for an operation outside the capability, past the type check', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability([]).actByName('garden.plant', { name: 'north' });

  expect(result).toStrictEqual({ kind: 'unreachable', operation: 'garden.plant' });
});

test('#act rolls back the writes of an apply that throws, and records the failure', async () => {
  const ctx = await setupTest();
  const result = await ctx.plant('thrower');
  const beds = await ctx.readBedNames();

  expect({ result, beds }).toStrictEqual({
    result: { kind: 'failed', actionID: expect.any(String), reason: 'the trowel broke' },
    beds: [],
  });
});

test('#act denies when the policy tries to change the input it judges', async () => {
  const ctx = await setupTest((_wired, input: PolicyInput) => {
    Object.assign(new Object(input.input), { name: 'south' });

    return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
  });

  const result = await ctx.plant('north');
  const beds = await ctx.readBedNames();

  expect({ kind: result.kind, beds }).toStrictEqual({
    kind: 'denied',
    beds: [],
  });
});

test('#act denies when the policy runs past its timeout', async () => {
  const asked = Promise.withResolvers<undefined>();

  const ctx = await setupTest(() => {
    asked.resolve(undefined);

    return new Promise(() => {});
  });

  const acting = ctx.plant('north');

  await asked.promise;

  ctx.clock.advance(5000);

  const result = await acting;

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: { text: 'the rules took longer than 5000 ms', credits: [] },
  });
});

test('#act holds an operation the policy asks about, with the reason for the hold', async () => {
  const ctx = await setupTest(() =>
    Promise.resolve({ kind: 'ask', reason: { text: 'a new bed needs a look', credits: [] } }),
  );

  const result = await ctx.plant('north');

  expect(result).toStrictEqual({
    kind: 'asked',
    actionID: expect.any(String),
    questionID: expect.any(String),
    shortID: expect.any(String),
    reason: { text: 'a new bed needs a look', credits: [] },
  });
});

test('#listOffered leaves unnamed keys open for a plain object input, which act drops', async () => {
  const ctx = await setupTest();
  const offered = await ctx.host.readPorts((wired) => ctx.capability().listOffered(wired));

  const listings = offered.filter((listing) => listing.operation.startsWith('garden.'));

  expect(listings.map((listing) => [listing.toolName, listing.input])).toStrictEqual([
    [
      'garden_plant',
      {
        $schema: expect.any(String),
        type: 'object',
        properties: { name: { type: 'string', minLength: 1 } },
        required: ['name'],
      },
    ],
  ]);
});

test('#act tells the policy which input fields the operation marks as content', async () => {
  const seen: (readonly string[] | null)[] = [];

  const ctx = await setupTest((_wired, input: PolicyInput) => {
    seen.push(input.contentArgs);

    return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
  });

  await ctx.plant('north');

  expect(seen).toStrictEqual([['name'], ['name']]);
});

test('#act gives prepare who asks for the action, and its cause', async () => {
  const ctx = await setupTest();

  const cause = [{ type: 'garden.bed', id: 'bed-1' }];

  await ctx.capability(['garden.plant'], { cause }).act('garden.plant', { name: 'north' });

  expect(ctx.preparedFor).toStrictEqual([
    { actor: { id: 'owner', label: 'Owner' }, cause, onlyUses: [], mayUse: expect.any(Function) },
  ]);
});

test('#capability acts for a cause whose type a core package declares, such as a thread of the agent', async () => {
  const ctx = await setupTest();

  const capability = ctx.capability(undefined, {
    cause: [{ type: 'agent.thread', id: 'thread-1' }],
  });

  const result = await capability.actByName('garden.plant', { name: 'north' });

  expect(result).toMatchObject({ kind: 'done' });
});

test.each([
  { cause: 'chores.task', why: 'a feature the plan leaves out' },
  { cause: 'agnt.thread', why: 'a misspelt core namespace' },
  { cause: 'agent.thred', why: 'a misspelt core subject' },
])('#capability refuses a cause of type $cause, from $why', async (row) => {
  const ctx = await setupTest();

  expect(() => ctx.capability(undefined, { cause: [{ type: row.cause, id: 'x-1' }] })).toThrow(
    `the cause type ${row.cause} is not declared`,
  );
});

test('#capability refuses an actor the installation never recorded, even under an installed label', async () => {
  const ctx = await setupTest();

  expect(() =>
    ctx.host.capability({ id: 'stranger-7c1d', label: 'Owner' }, ['garden.plant']),
  ).toThrowWithMessage(Error, 'the actor stranger-7c1d is not installed in this host');
});

test.each([
  { bound: 'no transport', options: {}, from: 'web' },
  { bound: 'push', options: { transport: 'push' }, from: 'web' },
])(
  '#act returns invalid, and never asks the policy, for a presence from $from on a capability bound to $bound',
  async (row) => {
    const judged: string[] = [];

    const ctx = await setupTest((_wired, input) => {
      judged.push(input.operation);

      return Promise.resolve({ kind: 'allow', reason: { text: 'all fine', credits: [] } });
    });

    const capability = ctx.capability(undefined, row.options);

    const result = await capability.actByName(
      'garden.plant',
      { name: 'north' },
      { presence: { transport: row.from, evidence: { tapped: true } } },
    );

    expect({ result, judged }).toStrictEqual({
      result: {
        kind: 'invalid',
        issues: [
          { path: ['presence'], message: `this capability takes no presence from ${row.from}` },
        ],
      },
      judged: [],
    });
  },
);

test("#startTestHost asks each service's guard before the policy, the first service first", async () => {
  const asked: string[] = [];

  const buildGuarded = (key: 'gate' | 'fence', refused: string): Service => ({
    key,
    guard: (policy) => (wired, input) => {
      asked.push(key);

      return JSON.stringify(input).includes(refused)
        ? Promise.resolve({
            kind: 'deny',
            reason: { text: `the ${key} is shut`, credits: [] },
          })
        : policy(wired, input);
    },
    start: () => ({}),
  });

  const ctx = await setupTest(allowAll, [
    buildGuarded('gate', 'south'),
    buildGuarded('fence', 'east'),
  ]);

  const south = await ctx.plant('south');

  const askedForSouth = asked.splice(0);

  const east = await ctx.plant('east');

  expect({ south, askedForSouth, east, asked, beds: await ctx.readBedNames() }).toMatchObject({
    south: { kind: 'denied', reason: { text: 'the gate is shut' } },
    askedForSouth: ['gate'],
    east: { kind: 'denied', reason: { text: 'the fence is shut' } },
    asked: ['gate', 'fence'],
    beds: [],
  });
});
