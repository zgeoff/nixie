import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { DirectoryEntry, PolicyInput, Ruling, ServiceContext } from '../types.ts';
import { createActorDirectory } from './create-actor-directory.ts';

// The crew owns the lifetime and the shifts that tell one piece of a helper's work from another, and
// the garden owns the work itself.
async function setupTest() {
  const crewKit = defineFeature<Record<string, never>>()({
    name: 'crew',
    subjects: {
      helper: { shortIDPrefix: 'hlp', forget: 'plain' },
      shift: { shortIDPrefix: 'shf', forget: 'plain', identifiesWork: true },
      grant: { shortIDPrefix: 'gnt', forget: 'plain' },
    },
    migrations: [],
  });

  const gardenKit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const reads = { changesData: false, undoable: true, destinations: [], widensAccess: false };

  const retire = crewKit.operation({
    description: 'Retires a helper.',
    input: z.object({ helperID: z.string() }),
    output: z.object({ withdrawn: z.number(), abandoned: z.number() }),
    impact: () => changes,
    describe: () => ({ sentence: 'Retire a helper.', fields: [] }),
    apply: async (tx, input) => {
      const stopped = await tx.stopCause({ type: 'crew.helper', id: input.helperID });

      return done({
        withdrawn: stopped.withdrawnQuestions,
        abandoned: stopped.abandonedSends,
      });
    },
  });

  // Ends a grant, as narrowing what a helper may do does before a narrower grant takes its place.
  const revoke = crewKit.operation({
    description: 'Revokes a grant.',
    input: z.object({ grantID: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Revoke a grant.', fields: [] }),
    apply: async (tx, input) => {
      await tx.stopCause({ type: 'crew.grant', id: input.grantID });

      return done(null);
    },
  });

  const pause = crewKit.operation({
    description: 'Pauses a shift.',
    input: z.object({ shiftID: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Pause a shift.', fields: [] }),
    apply: async (tx, input) => {
      await tx.hold({ type: 'crew.shift', id: input.shiftID }, 'paused');

      return done(null);
    },
  });

  const resume = crewKit.operation({
    description: 'Resumes a shift.',
    input: z.object({ shiftID: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Resume a shift.', fields: [] }),
    apply: async (tx, input) => {
      await tx.release({ type: 'crew.shift', id: input.shiftID }, 'paused');

      return done(null);
    },
  });

  const planted: string[] = [];
  const pruned: string[] = [];
  const ordered: string[] = [];

  const plant = gardenKit.operation({
    description: 'Plants a seed.',
    input: z.object({ seed: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Plant a seed.', fields: [] }),
    apply: (_tx, input) => {
      planted.push(input.seed);

      return done(null);
    },
  });

  const prune = gardenKit.operation({
    description: 'Prunes a bed.',
    input: z.object({ bedID: z.string(), note: z.string() }),
    output: z.null(),
    impact: (input) => ({
      ...changes,
      uses: [{ type: 'garden.bed', id: input.bedID }],
      replacesOlder: true,
    }),
    describe: () => ({ sentence: 'Prune a bed.', fields: [] }),
    apply: (_tx, input) => {
      pruned.push(input.note);

      return done(null);
    },
  });

  const erase = gardenKit.operation({
    description: 'Forgets an earlier action.',
    input: z.object({ actionID: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Forget an action.', fields: [] }),
    apply: async (tx, input) => {
      await tx.forget({ type: 'kernel.action', id: input.actionID });

      return done(null);
    },
  });

  const listAsks = gardenKit.operation({
    description: 'Reads the questions that a subject of this work caused.',
    input: z.object({ type: z.string(), id: z.string() }),
    output: z.null(),
    impact: () => reads,
    describe: () => ({ sentence: 'Read the questions.', fields: [] }),
    apply: async (tx, input) => {
      await tx.readOpenQuestions(input);

      return done(null);
    },
  });

  const order = gardenKit.operation({
    description: 'Orders a seed.',
    input: z.object({ seed: z.string() }),
    output: z.null(),
    impact: () => ({ ...changes, undoable: false, contacts: 'any' as const, uses: [], price: 0 }),
    describe: () => ({ sentence: 'Order a seed.', fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: z.object({ seed: z.string() }),
      retry: { kind: 'never' },
      waitMs: 0,
      attempt: (intent) => {
        ordered.push(intent.seed);

        return Promise.resolve('ordered');
      },
      record: (_tx, _intent, outcome) => {
        const answer = outcome.kind === 'done' ? done(null) : undefined;

        return Promise.resolve(answer);
      },
    },
  });

  const contexts: ServiceContext[] = [];

  const rounds = buildTestService({
    key: 'rounds',
    start: (_uses, context) => {
      contexts.push(context);

      return {};
    },
  });

  const added = new Map<string, DirectoryEntry>();

  const host = await startTestHost({
    features: [
      crewKit.feature({
        operations: {
          'crew.retire': retire,
          'crew.revoke': revoke,
          'crew.pause': pause,
          'crew.resume': resume,
        },
      }),
      gardenKit.feature({
        operations: {
          'garden.plant': plant,
          'garden.prune': prune,
          'garden.erase': erase,
          'garden.list-asks': listAsks,
          'garden.order': order,
        },
      }),
    ],
    services: [rounds.service],

    // Only a new prune waits for the user.
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      const isAsked = input.operation === 'garden.prune' && input.check.kind === 'new';
      const reason = { text: `ruled on ${input.operation}`, credits: [] };

      return Promise.resolve({ kind: isAsked ? 'ask' : 'allow', reason });
    },
    findActor: (actorID) => added.get(actorID) ?? { state: 'missing' },
  });

  return { host, added, contexts, planted, pruned, ordered, owner: host.capability() };
}

test('it gives an added actor a capability as the lookup records it, ending with its lifetime', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const capability = ctx.host.host.capability(
    { id: 'helper-1', label: 'Impostor' },
    ['garden.plant'],
    { cause: [{ type: 'crew.shift', id: 's1' }] },
  );

  expect({ actor: capability.actor, cause: capability.cause }).toStrictEqual({
    actor: { id: 'helper-1', label: 'Fern' },
    cause: [
      { type: 'crew.shift', id: 's1' },
      { type: 'crew.helper', id: 'h1' },
    ],
  });
});

test('it names a lifetime once when the caller names it too', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const capability = ctx.host.host.capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant'], {
    cause: [
      { type: 'crew.helper', id: 'h1' },
      { type: 'crew.shift', id: 's1' },
    ],
  });

  expect(capability.cause).toStrictEqual([
    { type: 'crew.shift', id: 's1' },
    { type: 'crew.helper', id: 'h1' },
  ]);
});

test('it keeps an installed actor as it is when the lookup has its ID too', async () => {
  const ctx = await setupTest();

  ctx.added.set('owner', { state: 'retired', actor: { id: 'owner', label: 'Shadow' } });

  const capability = ctx.host.host.capability({ id: 'owner', label: 'Owner' }, ['garden.plant']);

  expect({ actor: capability.actor, cause: capability.cause }).toStrictEqual({
    actor: { id: 'owner', label: 'Owner' },
    cause: [],
  });
});

test.each([
  {
    name: 'a retired actor',
    entry: { state: 'retired', actor: { id: 'helper-1', label: 'Fern' } } as const,
    message: 'the actor helper-1 is retired',
  },
  {
    name: 'a missing actor',
    entry: { state: 'missing' } as const,
    message: 'the actor helper-1 is not installed in this host',
  },
])('it refuses a capability for $name', async (row) => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', row.entry);

  expect(() =>
    ctx.host.host.capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant']),
  ).toThrowWithMessage(Error, row.message);
});

test('it refuses an added actor whose lifetime is of no declared subject type', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'shed.hand', id: 'h1' },
  });

  expect(() =>
    ctx.host.host.capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant']),
  ).toThrow('shed.hand');
});

test('it gives a service a capability for an added actor by its ID', async () => {
  const ctx = await setupTest();

  const context = ctx.contexts.at(-1);

  invariant(context !== undefined, 'the service started');

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const capability = context.capability('helper-1', ['garden.plant'], []);

  expect({ actor: capability.actor, cause: capability.cause }).toStrictEqual({
    actor: { id: 'helper-1', label: 'Fern' },
    cause: [{ type: 'crew.helper', id: 'h1' }],
  });
});

test('it revokes a capability made before the actor retired, and one narrowed from it', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const cached = ctx.host.host.capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant']);

  await ctx.owner.act('crew.retire', { helperID: 'h1' });

  const results = [
    await cached.act('garden.plant', { seed: 'leek' }),
    await cached.narrow(['garden.plant'], []).act('garden.plant', { seed: 'kale' }),
  ];

  expect({ results, planted: ctx.planted }).toStrictEqual({
    results: [
      { kind: 'revoked', cause: { type: 'crew.helper', id: 'h1' } },
      { kind: 'revoked', cause: { type: 'crew.helper', id: 'h1' } },
    ],
    planted: [],
  });
});

test('it gives a repeat under a key the first result after the actor retired, and runs nothing again', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const cached = ctx.host.host.capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant']);

  const first = await cached.act('garden.plant', { seed: 'leek' }, { once: 'spring' });

  await ctx.owner.act('crew.retire', { helperID: 'h1' });

  const repeated = await cached.act('garden.plant', { seed: 'leek' }, { once: 'spring' });

  expect({ repeated, planted: ctx.planted }).toStrictEqual({
    repeated: first,
    planted: ['leek'],
  });
});

test('it runs an approval given after a restart as the added actor that asked', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const asked = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'])
    .act('garden.prune', { bedID: 'b1', note: 'roses' });

  invariant(asked.kind === 'asked', `the prune asks, got ${asked.kind}`);

  const next = await ctx.host.restart();
  const questions = await next.capability().act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const question = questions.value.find((candidate) => candidate.actionID === asked.actionID);

  invariant(question?.description.kind === 'drawn', 'the question has a description');

  await next.capability().act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  expect({ actorID: question.actorID, pruned: ctx.pruned }).toStrictEqual({
    actorID: 'helper-1',
    pruned: ['roses'],
  });
});

test("it withdraws a retired actor's waiting question, which stays readable and unanswerable after a restart", async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const asked = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'])
    .act('garden.prune', { bedID: 'b1', note: 'roses' });

  invariant(asked.kind === 'asked', `the prune asks, got ${asked.kind}`);

  await ctx.owner.act('crew.retire', { helperID: 'h1' });

  ctx.added.set('helper-1', { state: 'retired', actor: { id: 'helper-1', label: 'Fern' } });

  const next = await ctx.host.restart();

  const answered = await next.capability().act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  const questions = await next.capability().act('kernel.questions', {});

  invariant(answered.kind === 'done', `the answer is taken, got ${answered.kind}`);
  invariant(questions.kind === 'done', 'the questions read');

  expect({
    answered: answered.value,
    questions: questions.value.map((question) => [question.actorID, question.state.kind]),
    pruned: ctx.pruned,
  }).toStrictEqual({
    answered: {
      kind: 'closed',
      state: {
        kind: 'withdrawn',
        atMs: 0,
        by: { kind: 'stop', cause: { type: 'crew.helper', id: 'h1' } },
      },
      result: {
        kind: 'withdrawn',
        actionID: asked.actionID,
        by: { kind: 'stop', cause: { type: 'crew.helper', id: 'h1' } },
      },
    },
    questions: [['helper-1', 'withdrawn']],
    pruned: [],
  });

  expect(() =>
    next.host.capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune']),
  ).toThrowWithMessage(Error, 'the actor helper-1 is retired');
});

test("it abandons a retired actor's queued send, which no restart attempts", async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  await ctx.owner.act('crew.pause', { shiftID: 's1' });

  await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.order'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.order', { seed: 'leek' });

  const retired = await ctx.owner.act('crew.retire', { helperID: 'h1' });
  const next = await ctx.host.restart();

  await next.capability().act('crew.resume', { shiftID: 's1' });

  // A send queued after the release shows that the sends run again.
  await next.capability().act('garden.order', { seed: 'kale' });

  await waitFor(() => {
    expect(ctx.ordered).toContain('kale');
  });

  invariant(retired.kind === 'done', `the retirement runs, got ${retired.kind}`);

  expect({ abandoned: retired.value.abandoned, ordered: ctx.ordered }).toStrictEqual({
    abandoned: 1,
    ordered: ['kale'],
  });
});

test('it withdraws the card of an added actor that takes back its own proposal', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const helper = ctx.host.host.capability(
    { id: 'helper-1', label: 'Fern' },
    ['garden.prune', 'kernel.withdraw'],
    { cause: [{ type: 'crew.shift', id: 's1' }] },
  );

  const asked = await helper.act('garden.prune', { bedID: 'b1', note: 'roses' });

  invariant(asked.kind === 'asked', `the prune asks, got ${asked.kind}`);

  const withdrawn = await helper.act('kernel.withdraw', { proposalID: asked.shortID });
  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', 'the questions read');

  expect({ withdrawn, open: open.value }).toStrictEqual({
    withdrawn: {
      kind: 'done',
      actionID: expect.any(String),
      value: { status: 'withdrawn' },
      sources: [],
      changed: asked.shortID,
    },
    open: [],
  });
});

test('it refuses an added actor a proposal that its other work made', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const asked = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.prune', { bedID: 'b1', note: 'roses' });

  invariant(asked.kind === 'asked', `the prune asks, got ${asked.kind}`);

  const withdrawn = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['kernel.withdraw'], {
      cause: [{ type: 'crew.shift', id: 's2' }],
    })
    .act('kernel.withdraw', { proposalID: asked.shortID });

  expect(withdrawn).toMatchObject({ kind: 'refused', refusal: { code: 'not-yours' } });
});

test('it takes the cards of a revoked grant off the open ones, and keeps the others', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const wide = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'], {
      cause: [{ type: 'crew.grant', id: 'g1' }],
    })
    .act('garden.prune', { bedID: 'b1', note: 'roses' });

  const other = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'], {
      cause: [{ type: 'crew.grant', id: 'g2' }],
    })
    .act('garden.prune', { bedID: 'b2', note: 'thyme' });

  invariant(wide.kind === 'asked' && other.kind === 'asked', 'both prunes ask');

  await ctx.owner.act('crew.revoke', { grantID: 'g1' });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', 'the questions read');

  const cards = open.value.map((question) => question.id);

  expect(cards).toStrictEqual([other.questionID]);
});

test.each([
  { name: 'the same work', shiftID: 's1', states: ['withdrawn', 'open'] },
  { name: 'other work of the same actor', shiftID: 's2', states: ['open', 'open'] },
])('it replaces a card about the same thing only for $name', async (row) => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.prune', { bedID: 'b1', note: 'roses' });

  ctx.host.clock.advance(1);

  await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'], {
      cause: [{ type: 'crew.shift', id: row.shiftID }],
    })
    .act('garden.prune', { bedID: 'b1', note: 'thyme' });

  const questions = await ctx.owner.act('kernel.questions', {});

  invariant(questions.kind === 'done', 'the questions read');

  expect(questions.value.map((question) => question.state.kind)).toStrictEqual([...row.states]);
});

test('it lets an action forget an earlier one of its own work', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const planted = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.plant', { seed: 'leek' });

  invariant(planted.kind === 'done', `the plant runs, got ${planted.kind}`);

  const erased = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.erase'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.erase', { actionID: planted.actionID });

  expect(erased).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: null,
    sources: [],
    changed: planted.actionID,
  });
});

test("it fails an action that forgets an earlier one of the same actor's other work", async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const planted = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.plant'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.plant', { seed: 'leek' });

  invariant(planted.kind === 'done', `the plant runs, got ${planted.kind}`);

  const erased = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.erase'], {
      cause: [{ type: 'crew.shift', id: 's2' }],
    })
    .act('garden.erase', { actionID: planted.actionID });

  expect(erased).toMatchObject({ kind: 'failed' });
});

test('it reads for an action the questions about a shift of its cause', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const listed = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.list-asks'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.list-asks', { type: 'crew.shift', id: 's1' });

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: null,
    sources: [],
  });
});

test('it refuses an action the questions about its lifetime, which names no one piece of work', async () => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const listed = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.list-asks'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.list-asks', { type: 'crew.helper', id: 'h1' });

  expect(listed).toMatchObject({ kind: 'failed' });
});

test('#createActorDirectory throws when the lookup gives another actor', () => {
  const directory = createActorDirectory([], () => ({
    state: 'retired',
    actor: { id: 'helper-2', label: 'Moss' },
  }));

  expect(() => directory.resolve({ id: 'helper-1', label: 'Fern' })).toThrow(
    'the lookup of the actor helper-1 gave another actor',
  );
});

test('#createActorDirectory throws when the listing names one actor twice', () => {
  const entry = {
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
    state: 'active',
  } as const;

  const directory = createActorDirectory([], undefined, () => [entry, entry]);

  expect(() => directory.listNamed()).toThrow('the listed actors name one actor twice');
});

test.each([
  { name: 'a shift it shares and the same lifetime', shifts: ['s2', 's1'] },
  { name: 'the same lifetime alone', shifts: ['s2'] },
])("it keeps a scheduled shift's proposal from another with $name", async (row) => {
  const ctx = await setupTest();

  ctx.added.set('helper-1', {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'crew.helper', id: 'h1' },
  });

  const asked = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['garden.prune'], {
      cause: [{ type: 'crew.shift', id: 's1' }],
    })
    .act('garden.prune', { bedID: 'b1', note: 'roses' });

  invariant(asked.kind === 'asked', `the prune asks, got ${asked.kind}`);

  const withdrawn = await ctx.host.host
    .capability({ id: 'helper-1', label: 'Fern' }, ['kernel.withdraw'], {
      cause: row.shifts.map((id) => ({ type: 'crew.shift', id })),
    })
    .act('kernel.withdraw', { proposalID: asked.shortID });

  expect(withdrawn).toMatchObject({ kind: 'refused', refusal: { code: 'not-yours' } });
});

test('#createActorDirectory binds a system actor without looking it up', () => {
  const lookups: string[] = [];

  const directory = createActorDirectory([], (actorID) => {
    lookups.push(actorID);

    return { state: 'missing' };
  });

  expect({ isBound: directory.isBound('system/garden', []), lookups }).toStrictEqual({
    isBound: true,
    lookups: [],
  });
});
