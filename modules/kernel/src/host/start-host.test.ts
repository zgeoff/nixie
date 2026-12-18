import { expect, test } from 'bun:test';
import { z } from 'zod';
import { allowAll } from '../authoring/allow-all.ts';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildSubjectsService } from '../test-utils/build-subjects-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Policy, PolicyInput } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string; name: string };
}

async function setupTest(policy: Policy = allowAll) {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'b' } },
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

      await tx.append({ kind: 'garden.bed-planted', subject: bed, payload: { name: input.name } });

      if (input.name === 'thrower') {
        throw new Error('the trowel broke');
      }

      return done({ bedID: bed.id });
    },
  });

  const beds = kit.projection({
    name: 'beds',
    version: '1',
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
    policy,
    services: [buildSubjectsService('agent', ['thread'])],
  });

  return {
    ...testHost,
    prepared,
    preparedFor,
    plant: (name: unknown) => testHost.capability().actUnchecked('garden.plant', { name }),
    readBedNames: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_beds').select('name').orderBy('name').execute();

        return rows.map((row) => row.name);
      }),
  };
}

test('#act runs an allowed operation and projects its event', async () => {
  const ctx = await setupTest();
  const result = await ctx.plant('north');

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { bedID: expect.any(String) },
    sources: [{ type: 'garden.bed', id: expect.any(String) }],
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
      issues: [{ path: ['name'], message: expect.any(String), code: 'too_small' }],
    },
    beds: [],
  });
});

test('#act returns unreachable for an operation outside the capability, past the type check', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability([]).actUnchecked('garden.plant', { name: 'north' });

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
    reason: { text: 'the policy took longer than 5000 ms', credits: [] },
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

test('#list leaves unnamed keys open for a plain object input, which act drops', async () => {
  const ctx = await setupTest();

  const listings = ctx
    .capability()
    .list()
    .filter((listing) => listing.operation.startsWith('garden.'));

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

test('#act gives prepare the actor and the cause of the action', async () => {
  const ctx = await setupTest();

  const cause = [{ type: 'garden.bed', id: 'bed-1' }];

  await ctx.capability(['garden.plant'], { cause }).act('garden.plant', { name: 'north' });

  expect(ctx.preparedFor).toStrictEqual([{ actor: { id: 'owner', label: 'Owner' }, cause }]);
});

test('#capability acts for a cause whose type a service declares, such as a thread of the agent', async () => {
  const ctx = await setupTest();

  const capability = ctx.capability(undefined, {
    cause: [{ type: 'agent.thread', id: 'thread-1' }],
  });

  const result = await capability.actUnchecked('garden.plant', { name: 'north' });

  expect(result).toMatchObject({ kind: 'done' });
});

test.each([
  { cause: 'chores.task', why: 'a feature the plan leaves out' },
  { cause: 'agnt.thread', why: 'a misspelt service' },
  { cause: 'agent.thred', why: 'a misspelt subject of a service' },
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

    const result = await capability.actUnchecked(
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

test('#startHost runs the upgrade step before new migrations, and not on a start with none', async () => {
  const seen: string[] = [];

  const buildShed = (migrations: readonly string[]) =>
    defineFeature<Record<string, never>>()({
      name: 'shed',
      subjects: {},
      migrations: migrations.map((name) => ({
        name,
        up: (db) => {
          seen.push(name);

          return db.schema.createTable(`shed_${name}`).addColumn('id', 'text').execute();
        },
      })),
    }).feature({ operations: {} });

  const first = await startTestHost({
    features: [buildShed(['tools'])],
    beforeUpgrade: () => {
      seen.push('copied');

      return Promise.resolve();
    },
  });

  const same = await first.restart([buildShed(['tools'])]);

  const before = [...new Set(seen)];

  seen.length = 0;

  await same.restart([buildShed(['tools', 'pots'])]);

  expect({ before, isCopied: seen.includes('copied') }).toStrictEqual({
    before: ['tools'],
    isCopied: true,
  });
});
