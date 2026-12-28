import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { readTestKernel } from '../test-utils/read-test-kernel.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { DirectoryEntry, PolicyInput, Ruling } from '../types.ts';
import { readActorHold } from './read-actor-hold.ts';

// The garden holds a helper's lifetime beside its own work, and the host's lookup of added actors is a
// map the test can drop a helper from. A dig and a sow drop the helper while they prepare.
async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { helper: { shortIDPrefix: 'hlp', forget: 'plain' } },
    migrations: [],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const added = new Map<string, DirectoryEntry>();

  // The actors whose chain of callers can't be resolved.
  const unresolved = new Set<string>();

  const planted: string[] = [];
  const ordered: string[] = [];
  const lookups: string[] = [];

  const plant = kit.operation({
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

  // What a dig loses while it prepares: the lookup's entry for the helper, or its chain of callers.
  const loses = { lookup: true };

  // How many lookups had run at each prepare.
  const prepares: number[] = [];

  const loseHelper = (): Promise<null> => {
    prepares.push(lookups.length);

    if (loses.lookup) {
      added.delete('helper-1');
    } else {
      unresolved.add('helper-1');
    }

    return Promise.resolve(null);
  };

  const sow = kit.operation({
    description: 'Sows a row.',
    input: z.object({ seed: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Sow a row.', fields: [] }),
    prepare: loseHelper,
    apply: (_tx, input) => {
      planted.push(input.seed);

      return Promise.resolve(done(null));
    },
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: z.object({ seed: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Dig a bed.', fields: [] }),
    prepare: loseHelper,
    apply: (_tx, input) => {
      planted.push(input.seed);

      return Promise.resolve(done(null));
    },
  });

  const retire = kit.operation({
    description: 'Retires a helper.',
    input: z.object({ helperID: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Retire a helper.', fields: [] }),
    apply: async (tx, input) => {
      await tx.stopCause({ type: 'garden.helper', id: input.helperID });

      return done(null);
    },
  });

  const pause = kit.operation({
    description: 'Pauses the garden.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Pause the garden.', fields: [] }),
    apply: async (tx) => {
      await tx.hold({ type: 'garden.helper', id: 'h1' }, 'paused');

      return done(null);
    },
  });

  const resume = kit.operation({
    description: 'Resumes the garden.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Resume the garden.', fields: [] }),
    apply: async (tx) => {
      await tx.release({ type: 'garden.helper', id: 'h1' }, 'paused');

      return done(null);
    },
  });

  const order = kit.operation({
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

  // The courier's answer to a parcel is lost once the test lets it go, and only a probe finds it.
  const shipped: string[] = [];
  const probed: string[] = [];
  const answer = Promise.withResolvers<undefined>();

  const ship = kit.operation({
    description: 'Ships a parcel.',
    input: z.object({ parcel: z.string() }),
    output: z.null(),
    impact: () => ({ ...changes, undoable: false, contacts: 'any' as const, uses: [], price: 0 }),
    describe: () => ({ sentence: 'Ship a parcel.', fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: z.object({ parcel: z.string() }),
      retry: { kind: 'never' },
      waitMs: 0,
      attempt: async (intent) => {
        shipped.push(intent.parcel);

        await answer.promise;

        throw new Error('the courier did not answer');
      },
      probe: () => {
        probed.push('asked the courier');

        return Promise.resolve({ kind: 'landed' as const, sent: 'shipped' });
      },
      record: (_tx, _intent, outcome) => {
        const recorded = outcome.kind === 'done' ? done(null) : undefined;

        return Promise.resolve(recorded);
      },
    },
  });

  const host = await startTestHost({
    features: [
      kit.feature({
        operations: {
          'garden.plant': plant,
          'garden.sow': sow,
          'garden.dig': dig,
          'garden.retire': retire,
          'garden.pause': pause,
          'garden.resume': resume,
          'garden.order': order,
          'garden.ship': ship,
        },
      }),
    ],

    // Only a helper's new plant or dig waits for the user.
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      const isAsked =
        input.actor.id === 'helper-1' &&
        input.check.kind === 'new' &&
        (input.operation === 'garden.plant' || input.operation === 'garden.dig');

      const reason = { text: `ruled on ${input.operation}`, credits: [] };

      return Promise.resolve({ kind: isAsked ? 'ask' : 'allow', reason });
    },
    findActor: (actorID) => {
      lookups.push(actorID);

      return added.get(actorID) ?? { state: 'missing' };
    },
    readIsWorkResolved: (_wired, work) => {
      const isResolved = !unresolved.has(work.actor.id);

      return Promise.resolve(isResolved);
    },
  });

  const helper: DirectoryEntry = {
    state: 'active',
    actor: { id: 'helper-1', label: 'Fern' },
    lifetime: { type: 'garden.helper', id: 'h1' },
  };

  added.set('helper-1', helper);

  return {
    host,
    added,
    helper,
    unresolved,
    loses,
    prepares,
    planted,
    ordered,
    shipped,
    probed,
    loseAnswer: () => {
      answer.resolve(undefined);
    },
    lookups,
    owner: host.capability(),
    answer: async (questionID: string) => {
      const owner = host.capability();

      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const question = questions.value.find((candidate) => candidate.id === questionID);

      invariant(question?.description.kind === 'drawn', 'the question has a description');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    buildHelper: () =>
      host.host.capability({ id: 'helper-1', label: 'Fern' }, [
        'garden.plant',
        'garden.sow',
        'garden.dig',
        'garden.order',
        'garden.ship',
      ]),
  };
}

test('it holds an approval while the lookup has no entry for who asked, and runs it once it does', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.plant', { seed: 'leek' });

  invariant(asked.kind === 'asked', `the plant asks, got ${asked.kind}`);

  ctx.added.delete('helper-1');

  const answered = await ctx.answer(asked.questionID);

  await ctx.host.runWorker('kernel.due');

  const whileMissing = [...ctx.planted];

  ctx.added.set('helper-1', ctx.helper);
  ctx.host.clock.advance(60_000);

  await ctx.host.runWorker('kernel.due');

  invariant(answered.kind === 'done', `the answer is taken, got ${answered.kind}`);

  expect({ answered: answered.value, whileMissing, planted: ctx.planted }).toStrictEqual({
    answered: {
      kind: 'held',
      by: [
        {
          subject: { type: 'kernel.actor', id: 'helper-1' },
          reason: 'kernel.unresolved-actor',
          sinceMs: expect.any(Number),
        },
      ],
    },
    whileMissing: [],
    planted: ['leek'],
  });
});

test('it runs nothing for a cached capability of an unresolved actor, and records nothing', async () => {
  const ctx = await setupTest();

  const cached = ctx.buildHelper();

  ctx.added.delete('helper-1');

  const missing = await cached.act('garden.order', { seed: 'leek' });

  ctx.added.set('helper-1', ctx.helper);

  const found = await cached.act('garden.order', { seed: 'leek' });

  await waitFor(() => {
    expect(ctx.ordered).toStrictEqual(['leek']);
  });

  expect({ missing, found }).toStrictEqual({
    missing: { kind: 'stopped', hasBegun: false },
    found: {
      kind: 'sending',
      actionID: expect.any(String),
      sendID: expect.any(String),
      sources: [],
    },
  });
});

test('it revokes rather than holds the cached capability of an actor that was retired', async () => {
  const ctx = await setupTest();

  const cached = ctx.buildHelper();

  await ctx.owner.act('garden.retire', { helperID: 'h1' });

  ctx.added.set('helper-1', { state: 'retired', actor: { id: 'helper-1', label: 'Fern' } });

  const result = await cached.act('garden.order', { seed: 'leek' });

  expect(result).toStrictEqual({ kind: 'revoked', cause: { type: 'garden.helper', id: 'h1' } });
});

test('it applies nothing when the lookup loses the actor while the action prepares', async () => {
  const ctx = await setupTest();
  const sown = await ctx.buildHelper().act('garden.sow', { seed: 'leek' });

  expect({ sown, planted: ctx.planted }).toStrictEqual({
    sown: { kind: 'stopped', hasBegun: true },
    planted: [],
  });
});

test.each([
  { name: 'the actor', isLookup: true },
  { name: 'a caller', isLookup: false },
])(
  'it keeps an approved action uncommitted when $name is lost while it prepares, and runs it once found',
  async (row) => {
    const ctx = await setupTest();
    const asked = await ctx.buildHelper().act('garden.dig', { seed: 'leek' });

    invariant(asked.kind === 'asked', `the dig asks, got ${asked.kind}`);

    ctx.loses.lookup = row.isLookup;

    const answering = ctx.answer(asked.questionID);

    // Lookups that go on past the prepare show the commit looking again and again.
    await waitFor(() => {
      ctx.host.clock.advance(250);

      expect(ctx.lookups.length - (ctx.prepares[0] ?? Number.MAX_SAFE_INTEGER)).toBeGreaterThan(12);
    });

    const waiting = Bun.peek.status(answering);
    const whileLost = [...ctx.planted];

    ctx.added.set('helper-1', ctx.helper);
    ctx.unresolved.clear();

    await waitFor(() => {
      ctx.host.clock.advance(250);

      expect(ctx.planted).toStrictEqual(['leek']);
    });

    const answered = await answering;

    expect({ waiting, whileLost, answered, prepares: ctx.prepares.length }).toStrictEqual({
      waiting: 'pending',
      whileLost: [],
      answered: {
        kind: 'done',
        actionID: expect.any(String),
        value: {
          kind: 'answered',
          result: { kind: 'done', actionID: asked.actionID, value: null, sources: [] },
        },
        sources: [
          { type: 'kernel.question', id: asked.questionID },
          { type: 'kernel.action', id: asked.actionID },
        ],
      },
      prepares: 1,
    });
  },
);

test.each([
  {
    name: 'its work is stopped',
    end: 'stop',
    result: { kind: 'revoked', cause: { type: 'garden.helper', id: 'h1' } },
  },
  {
    name: 'the action is forgotten',
    end: 'forget',
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'A forget came during this action, so nixie kept nothing from it.',
    },
  },
] as const)('it ends the wait of a prepared approval once $name', async (row) => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.dig', { seed: 'leek' });

  invariant(asked.kind === 'asked', `the dig asks, got ${asked.kind}`);

  const answering = ctx.answer(asked.questionID);

  await waitFor(() => {
    ctx.host.clock.advance(250);

    expect(ctx.lookups.length - (ctx.prepares[0] ?? Number.MAX_SAFE_INTEGER)).toBeGreaterThan(12);
  });

  if (row.end === 'stop') {
    await ctx.owner.act('garden.retire', { helperID: 'h1' });

    ctx.added.set('helper-1', { state: 'retired', actor: { id: 'helper-1', label: 'Fern' } });
  } else {
    await ctx.owner.act('kernel.forget', {
      subject: { type: 'kernel.action', id: asked.actionID },
    });
  }

  await waitFor(() => {
    ctx.host.clock.advance(250);

    expect(Bun.peek.status(answering)).toBe('fulfilled');
  });

  const answered = await answering;

  expect({ answered, planted: ctx.planted }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'answered', result: row.result },
      sources: [
        { type: 'kernel.question', id: asked.questionID },
        { type: 'kernel.action', id: asked.actionID },
      ],
    },
    planted: [],
  });
});

test('it records a prepared approval as begun when nixie stops while it waits', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.dig', { seed: 'leek' });

  invariant(asked.kind === 'asked', `the dig asks, got ${asked.kind}`);

  // The stopped host can't record the answering call itself, so only the approved action is read.
  const answering = toSettledResult(ctx.answer(asked.questionID));

  await waitFor(() => {
    ctx.host.clock.advance(250);

    expect(ctx.lookups.length - (ctx.prepares[0] ?? Number.MAX_SAFE_INTEGER)).toBeGreaterThan(12);
  });

  const next = await ctx.host.restart();

  await answering;

  const recorded = await next.capability().act('kernel.result', { actionID: asked.actionID });

  invariant(recorded.kind === 'done', `the result reads, got ${recorded.kind}`);

  // A failure is all the test decides of what the next start recorded.
  expect(recorded.value.result).toMatchObject({
    kind: 'failed',
    reason: expect.stringContaining('nixie stopped after it began this approved action'),
  });

  expect(ctx.planted).toStrictEqual([]);
});

test('it holds an approval of an operation that prepares while a caller is unresolved', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.dig', { seed: 'leek' });

  invariant(asked.kind === 'asked', `the dig asks, got ${asked.kind}`);

  ctx.unresolved.add('helper-1');

  const answered = await ctx.answer(asked.questionID);

  expect({ answered, prepares: ctx.prepares }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'held',
        by: [
          {
            subject: { type: 'kernel.actor', id: 'helper-1' },
            reason: 'kernel.unresolved-caller',
            sinceMs: expect.any(Number),
          },
        ],
      },
      sources: [
        { type: 'kernel.question', id: asked.questionID },
        { type: 'kernel.action', id: asked.actionID },
      ],
    },
    prepares: [],
  });
});

test('it keeps a queued send waiting while the lookup has no entry for who asked', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.pause', {});
  await ctx.buildHelper().act('garden.order', { seed: 'leek' });

  ctx.added.delete('helper-1');

  await ctx.owner.act('garden.resume', {});

  // A send of an installed actor shows that the sends run again.
  await ctx.owner.act('garden.order', { seed: 'kale' });

  await waitFor(() => {
    expect(ctx.ordered).toContain('kale');
  });

  const whileMissing = [...ctx.ordered];

  ctx.added.set('helper-1', ctx.helper);
  ctx.host.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.ordered).toContain('leek');
  });

  expect(whileMissing).toStrictEqual(['kale']);
});

test("it keeps a queued send waiting while who delegated it can't be resolved", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.pause', {});
  await ctx.buildHelper().act('garden.order', { seed: 'leek' });

  ctx.unresolved.add('helper-1');

  await ctx.owner.act('garden.resume', {});

  // A send of an installed actor shows that the sends run again.
  await ctx.owner.act('garden.order', { seed: 'kale' });

  await waitFor(() => {
    expect(ctx.ordered).toContain('kale');
  });

  const whileUnresolved = [...ctx.ordered];

  ctx.unresolved.clear();
  ctx.host.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.ordered).toContain('leek');
  });

  expect(whileUnresolved).toStrictEqual(['kale']);
});

test('it follows nothing for an unresolved actor, and catches up once the lookup names it', async () => {
  const ctx = await setupTest();

  const cached = ctx.host.host.capability({ id: 'helper-1', label: 'Fern' }, ['kernel.questions']);

  await ctx.owner.act('garden.order', { seed: 'kale' });

  ctx.added.delete('helper-1');

  const controller = new AbortController();

  const seen: string[] = [];
  const lookedUpBefore = ctx.lookups.length;

  const following = (async () => {
    for await (const event of cached.follow(0, controller.signal)) {
      seen.push(event.kind);
      break;
    }
  })();

  // Two lookups show that follow has read the log twice.
  await waitFor(() => {
    ctx.host.clock.advance(250);

    expect(ctx.lookups.length - lookedUpBefore).toBeGreaterThanOrEqual(2);
  });

  const whileMissing = [...seen];

  ctx.added.set('helper-1', ctx.helper);

  await waitFor(() => {
    ctx.host.clock.advance(250);

    expect(seen).toHaveLength(1);
  });

  await following;

  controller.abort();

  expect(whileMissing).toStrictEqual([]);
});

test.each([
  { name: 'an installed actor whose role a release dropped', actorID: 'actor-7', expected: null },
  {
    name: 'an ID that nixie never recorded',
    actorID: 'helper-9',
    expected: {
      subject: { type: 'kernel.actor', id: 'helper-9' },
      reason: 'kernel.unresolved-actor',
      sinceMs: expect.any(Number),
    },
  },
])('#readActorHold answers for $name', async (row) => {
  const host = await startTestHost({
    features: [],
    actors: [
      { id: 'owner', label: 'Ash' },
      { id: 'actor-7', role: 'helper', label: 'Wren' },
    ],
  });

  // Neither is bound, as neither is installed in a host that declares only the owner.
  const hold = await readTestKernel(host, (_context, ktx) =>
    readActorHold(
      ktx,
      {
        isActorBound: () => false,
        isActorRetired: () => false,
        readIsWorkResolved: () => Promise.resolve(true),
      },
      { actorID: row.actorID, cause: [] },
    ),
  );

  expect(hold).toStrictEqual(row.expected);
});

test("it still asks what happened to a retired actor's send once its work is stopped", async () => {
  const ctx = await setupTest();

  await ctx.buildHelper().act('garden.ship', { parcel: 'bulbs' });

  await waitFor(() => {
    expect(ctx.shipped).toStrictEqual(['bulbs']);
  });

  await ctx.owner.act('garden.retire', { helperID: 'h1' });

  ctx.added.set('helper-1', { state: 'retired', actor: { id: 'helper-1', label: 'Fern' } });
  ctx.loseAnswer();

  await waitFor(() => {
    ctx.host.clock.advance(60_000);

    expect(ctx.probed).toStrictEqual(['asked the courier']);
  });
});
