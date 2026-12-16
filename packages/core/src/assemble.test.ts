import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { assemble } from './assemble.ts';
import { feature } from './feature.ts';
import { host } from './host.ts';
import { operation } from './operation.ts';
import type { Decision, Policy } from './types.ts';

function setupTest(rules: Record<string, Decision | 'throw'>) {
  const waterings = { count: 0 };
  const plant = z.object({ id: z.string(), name: z.string(), bed: z.string() });
  const bedInput = z.object({ bed: z.string() });
  const addInput = z.object({ name: z.string(), bed: z.string() });
  const waterInput = z.object({ bed: z.string(), at: z.string() });
  const plants: z.infer<typeof plant>[] = [];
  const nowMs = { value: Date.parse('2030-01-01T00:00:00Z') };

  const find = operation({
    help: 'Find plants in a bed',
    example: { bed: 'north' },
    input: bedInput,
    output: z.array(plant),
    run: (input) => plants.filter((item) => item.bed === input.bed),
  });

  const add = operation({
    help: 'Add a plant',
    example: { name: 'Kale', bed: 'north' },
    input: addInput,
    output: plant,
    run: (input, runContext) => {
      const added = { id: runContext.attempt, name: input.name, bed: input.bed };

      plants.push(added);

      return added;
    },
  });

  const water = operation({
    help: 'Water a bed at a time',
    example: { bed: 'north', at: '2030-01-02T00:00:00Z' },
    input: waterInput,
    output: bedInput,
    run: async (input) => {
      await Promise.resolve();

      waterings.count += 1;

      return { bed: input.bed };
    },
    stale: (input) => {
      if (input.bed === 'broken') {
        throw new Error('sensor offline');
      }

      return Date.parse(input.at) < nowMs.value ? 'due time has passed' : undefined;
    },
  });

  const garden = feature('garden', 'Find and add plants', { find, add, water });

  const policy: Policy = (attempt) => {
    const rule = rules[attempt.operation] ?? 'deny';

    if (rule === 'throw') {
      throw new Error('rule store unreachable');
    }

    return rule;
  };

  const clock = { now: () => new Date(nowMs.value) };
  const app = assemble({ policy, features: [garden], clock });
  const caller = app.forActor({ id: 'tester', role: 'owner' });

  return { app, caller, plants, nowMs, garden, waterings };
}

test('it runs the step once when two approvals arrive together', async () => {
  const ctx = setupTest({ 'garden.water': 'ask' });

  const run = await ctx.caller.run((api) =>
    api.garden.water({ bed: 'north', at: '2030-01-02T00:00:00Z' }),
  );

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  const answers = await Promise.all([
    ctx.app.owner.answer(stepID, 'approve'),
    ctx.app.owner.answer(stepID, 'approve'),
  ]);

  expect({ answers, waterings: ctx.waterings.count }).toStrictEqual({
    answers: [
      { kind: 'settled', receipt: expect.objectContaining({ outcome: 'done' }) },
      { kind: 'already-settled', receipt: expect.objectContaining({ outcome: 'done' }) },
    ],
    waterings: 1,
  });
});

test('it approves the input as held even after the caller changes its own copy', async () => {
  const ctx = setupTest({ 'garden.water': 'ask' });
  const request = { bed: 'north', at: '2030-01-02T00:00:00Z' };

  const run = await ctx.caller.run((api) => api.garden.water(request));

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  request.at = '2029-01-01T00:00:00Z';

  const pendingInput = run.kind === 'held' ? run.pending.input : null;

  const rewritten =
    typeof pendingInput === 'object' &&
    pendingInput !== null &&
    Reflect.set(pendingInput, 'at', '2029-01-01T00:00:00Z');

  const answer = await ctx.app.owner.answer(stepID, 'approve');

  expect({ rewritten, answer }).toStrictEqual({
    rewritten: false,
    answer: {
      kind: 'settled',
      receipt: expect.objectContaining({
        outcome: 'done',
        input: { bed: 'north', at: '2030-01-02T00:00:00Z' },
      }),
    },
  });
});

test('it settles an approval as failed when the stale check throws', async () => {
  const ctx = setupTest({ 'garden.water': 'ask' });

  const run = await ctx.caller.run((api) =>
    api.garden.water({ bed: 'broken', at: '2030-01-02T00:00:00Z' }),
  );

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  const answer = await ctx.app.owner.answer(stepID, 'approve');

  expect({ answer, pending: ctx.app.owner.pending() }).toStrictEqual({
    answer: {
      kind: 'settled',
      receipt: expect.objectContaining({
        outcome: 'failed',
        reason: 'approval check failed: sensor offline',
      }),
    },
    pending: [],
  });
});

test('it fails the step and halts the run when the policy throws', async () => {
  const ctx = setupTest({ 'garden.find': 'throw' });

  const run = await ctx.caller.run(async (api) => {
    await Promise.allSettled([api.garden.find({ bed: 'north' })]);

    return api.garden.find({ bed: 'south' });
  });

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'policy failed: rule store unreachable',
    steps: [expect.objectContaining({ outcome: 'failed' })],
  });
});

test('it stamps the activity record with the app clock', async () => {
  const ctx = setupTest({ 'garden.find': 'allow' });

  await ctx.caller.run((api) => api.garden.find({ bed: 'north' }));

  expect(ctx.app.owner.activity().map((entry) => entry.at)).toStrictEqual([
    '2030-01-01T00:00:00.000Z',
  ]);
});

test('it returns typed results and one receipt per call for an allowed program', async () => {
  const ctx = setupTest({ 'garden.add': 'allow', 'garden.find': 'allow' });

  const run = await ctx.caller.run(async (api) => {
    await api.garden.add({ name: 'Kale', bed: 'north' });

    return api.garden.find({ bed: 'north' });
  });

  expect(run).toStrictEqual({
    kind: 'done',
    result: [{ id: expect.any(String), name: 'Kale', bed: 'north' }],
    steps: [
      expect.objectContaining({ operation: 'garden.add', outcome: 'done' }),
      expect.objectContaining({ operation: 'garden.find', outcome: 'done' }),
    ],
  });
});

test('it infers client types from the schemas and refuses a missing field or an absent feature', () => {
  const ctx = setupTest({});

  type Api = Parameters<Parameters<typeof ctx.caller.run>[0]>[0];

  type Found = Awaited<ReturnType<Api['garden']['find']>>;

  expectTypeOf<Found>().toEqualTypeOf<{ id: string; name: string; bed: string }[]>();
  expectTypeOf<Record<string, never>>().not.toExtend<Parameters<Api['garden']['find']>[0]>();
  expectTypeOf<Api>().not.toHaveProperty('purchasing');
});

test('it fails a guessed operation and refuses later calls the program makes after catching', async () => {
  const ctx = setupTest({ 'garden.find': 'allow' });

  const run = await ctx.caller.run(async (api) => {
    const dig: unknown = Reflect.get(api.garden, 'dig');

    if (typeof dig === 'function') {
      await Promise.allSettled([Reflect.apply(dig, undefined, [{ bed: 'north' }])]);
    }

    return api.garden.find({ bed: 'north' });
  });

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'unavailable operation garden.dig',
    steps: [expect.objectContaining({ operation: 'garden.dig', outcome: 'failed' })],
  });
});

test('it fails invalid input at dispatch even when the caller skips the types', async () => {
  const ctx = setupTest({ 'garden.find': 'allow' });

  const run = await ctx.caller.run(async (api) => {
    const find: unknown = api.garden.find;

    const found: unknown =
      typeof find === 'function' ? await Reflect.apply(find, undefined, [{ bed: 3 }]) : null;

    return found;
  });

  expect(run).toMatchObject({ kind: 'stopped', steps: [{ outcome: 'failed' }] });
});

test('it hides operations outside the caller scope from the index and from dispatch', async () => {
  const ctx = setupTest({ 'garden.add': 'allow', 'garden.find': 'allow' });
  const scoped = ctx.app.forActor({ id: 'call-1', role: 'call' }, ['garden.find']);

  const run = await scoped.run((api) => api.garden.add({ name: 'Kale', bed: 'north' }));

  expect({ index: scoped.execute.index, run }).toStrictEqual({
    index: [{ feature: 'garden', summary: 'Find and add plants', operations: ['find'] }],
    run: expect.objectContaining({ kind: 'stopped', reason: 'unavailable operation garden.add' }),
  });
});

test('it stops on a denied operation', async () => {
  const ctx = setupTest({});

  const run = await ctx.caller.run((api) => api.garden.find({ bed: 'north' }));

  expect(run).toMatchObject({ kind: 'stopped', steps: [{ outcome: 'denied' }] });
});

test('it holds an asked operation without running the rest of the program', async () => {
  const ctx = setupTest({ 'garden.add': 'allow', 'garden.water': 'ask' });

  const run = await ctx.caller.run(async (api) => {
    const added = await api.garden.add({ name: 'Kale', bed: 'north' });

    await api.garden.water({ bed: added.bed, at: '2030-01-02T00:00:00Z' });

    return api.garden.add({ name: 'Chard', bed: 'north' });
  });

  expect({ run, plants: ctx.plants.map((item) => item.name) }).toStrictEqual({
    run: {
      kind: 'held',
      pending: expect.objectContaining({ operation: 'garden.water', input: expect.any(Object) }),
      steps: [
        expect.objectContaining({ outcome: 'done' }),
        expect.objectContaining({ outcome: 'held' }),
      ],
    },
    plants: ['Kale'],
  });
});

test('it runs an approved step once under the same step ID and reports a second answer as settled', async () => {
  const ctx = setupTest({ 'garden.water': 'ask' });

  const run = await ctx.caller.run((api) =>
    api.garden.water({ bed: 'north', at: '2030-01-02T00:00:00Z' }),
  );

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  const first = await ctx.app.owner.answer(stepID, 'approve');
  const second = await ctx.app.owner.answer(stepID, 'approve');

  expect([first, second]).toStrictEqual([
    { kind: 'settled', receipt: expect.objectContaining({ id: stepID, outcome: 'done' }) },
    { kind: 'already-settled', receipt: expect.objectContaining({ id: stepID, outcome: 'done' }) },
  ]);
});

test('it refuses an approval once the held step is stale', async () => {
  const ctx = setupTest({ 'garden.water': 'ask' });

  const run = await ctx.caller.run((api) =>
    api.garden.water({ bed: 'north', at: '2030-01-02T00:00:00Z' }),
  );

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  ctx.nowMs.value = Date.parse('2030-01-03T00:00:00Z');

  const answer = await ctx.app.owner.answer(stepID, 'approve');

  expect(answer).toStrictEqual({
    kind: 'settled',
    receipt: expect.objectContaining({ outcome: 'failed', reason: 'stale: due time has passed' }),
  });
});

test('it rejects two features that share a name before accepting work', () => {
  const ctx = setupTest({});
  const other = feature('garden', 'Another garden', {});

  expect(() => assemble({ policy: () => 'allow', features: [ctx.garden, other] })).toThrow(
    'assembled twice',
  );
});

test('it assembles one feature listed twice once', () => {
  const ctx = setupTest({});
  const app = assemble({ policy: () => 'allow', features: [ctx.garden, ctx.garden] });

  expect(app.forActor({ id: 'tester', role: 'owner' }).execute.index).toStrictEqual([
    { feature: 'garden', summary: 'Find and add plants', operations: ['find', 'add', 'water'] },
  ]);
});

test('it rejects a feature whose required feature is missing', () => {
  const lonely = feature('lonely', 'Needs a friend', {}, { requires: ['friend'] });

  expect(() => assemble({ policy: () => 'allow', features: [lonely] })).toThrow('requires friend');
});

test('it accepts a feature once its required feature is assembled too', () => {
  const lonely = feature('lonely', 'Needs a friend', {}, { requires: ['friend'] });
  const friend = feature('friend', 'Keeps company', {});

  expect(() => assemble({ policy: () => 'allow', features: [lonely, friend] })).not.toThrow();
});

test.each(['garden.beds', 'garden beds', '', 'describe'])(
  'it rejects the feature name %p before accepting work',
  (name) => {
    const garden = feature(name, 'Find plants', {});

    expect(() => assemble({ policy: () => 'allow', features: [garden] })).toThrow('is not allowed');
  },
);

test('it rejects an operation name containing a dot before accepting work', () => {
  const findAll = operation({
    help: 'Find every plant',
    example: {},
    input: z.object({}),
    output: z.array(z.string()),
    run: () => [],
  });

  const garden = feature('garden', 'Find plants', { 'find.all': findAll });

  expect(() => assemble({ policy: () => 'allow', features: [garden] })).toThrow('is not allowed');
});

test('it lets a host stop cancel and drain a running program and refuse a later one', async () => {
  const events: string[] = [];
  const gate = Promise.withResolvers<string>();

  const wait = operation({
    help: 'Wait for the gate',
    example: {},
    input: z.object({}),
    output: z.string(),
    run: () => gate.promise,
  });

  const slow = feature('slow', 'Waits', { wait });

  const server = host(async (life) => {
    await life.take(() => ({ close: () => events.push('store closed') }));

    const app = assemble({ policy: () => 'allow', features: [slow], admit: life.run });

    return app.forActor({ id: 'tester', role: 'owner' });
  });

  const caller = await server.ready;

  const running = caller.run((api) => api.slow.wait({}));
  const stopping = server.stop();

  const late = await caller.run((api) => api.slow.wait({}));

  events.push(`late run ${late.kind}`);
  gate.resolve('open');

  const [run, report] = await Promise.all([running, stopping]);

  expect({ run, report, events }).toStrictEqual({
    run: expect.objectContaining({ kind: 'stopped', reason: 'cancelled' }),
    report: { ok: true, cleanupErrors: [] },
    events: ['late run stopped', 'store closed'],
  });
});

test('it refuses an approval once the host stops and keeps the step held', async () => {
  const water = operation({
    help: 'Water a bed',
    example: { bed: 'north' },
    input: z.object({ bed: z.string() }),
    output: z.object({ bed: z.string() }),
    run: (input) => ({ bed: input.bed }),
  });

  const garden = feature('garden', 'Water beds', { water });
  const app = { current: assemble({ policy: () => 'ask', features: [garden] }) };

  const server = host(async (life) => {
    await life.take(() => ({ close: () => 'closed' }));

    app.current = assemble({ policy: () => 'ask', features: [garden], admit: life.run });

    return app.current.forActor({ id: 'tester', role: 'owner' });
  });

  const caller = await server.ready;
  const run = await caller.run((api) => api.garden.water({ bed: 'north' }));

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  await server.stop();

  const answer = await app.current.owner.answer(stepID, 'approve');

  expect({ answer, pending: app.current.owner.pending().map((step) => step.id) }).toStrictEqual({
    answer: { kind: 'refused', reason: 'host is stopping; the step stays held' },
    pending: [stepID],
  });
});
