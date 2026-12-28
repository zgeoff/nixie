import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { StillWorkingError } from '../authoring/still-working-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { readTestKernel } from '../test-utils/read-test-kernel.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionID, DirectoryEntry, PolicyInput, Ruling } from '../types.ts';

// A helper with a lifetime, whose lookup the test changes while a send is out, and couriers that the
// test answers. A parcel has a probe, a postcard may be sent again, and a letter only you may send
// again.
async function setupTest() {
  const added = new Map<string, DirectoryEntry>();

  const shipped: string[] = [];
  const probed: string[] = [];
  const posted: string[] = [];
  const written: string[] = [];
  const planted: string[] = [];
  const courier = Promise.withResolvers<'sent' | 'lost' | 'working'>();

  // Built again for the host that follows a crash, as a new process would.
  const buildGarden = () => {
    const kit = defineFeature<Record<string, never>>()({
      name: 'garden',
      subjects: { helper: { shortIDPrefix: 'hlp', forget: 'plain' } },
      migrations: [],
    });

    const changes = { changesData: true, undoable: false, destinations: [], widensAccess: false };
    const impact = () => ({ ...changes, contacts: 'any' as const, uses: [], price: 0 });
    const parcel = z.object({ name: z.string() });

    const ship = kit.operation({
      description: 'Ships a parcel.',
      input: parcel,
      output: z.null(),
      impact,
      describe: () => ({ sentence: 'Ship a parcel.', fields: [] }),
      apply: (tx, input) => tx.send(input),
      send: {
        intent: parcel,
        retry: { kind: 'never' },
        waitMs: 0,
        attempt: async (intent, context) => {
          shipped.push(intent.name);

          const given = await courier.promise;

          if (given === 'lost') {
            throw new Error('the courier did not answer');
          }

          if (given === 'working') {
            throw new StillWorkingError({ lookAtMs: context.times.queuedAtMs + 1000 });
          }

          return 'shipped';
        },
        probe: () => {
          probed.push('asked the courier');

          return Promise.resolve({ kind: 'landed' as const, sent: 'shipped' });
        },
        record: () => Promise.resolve(done(null)),
      },
    });

    const post = kit.operation({
      description: 'Posts a postcard.',
      input: parcel,
      output: z.null(),
      impact,
      describe: () => ({ sentence: 'Post a postcard.', fields: [] }),
      apply: (tx, input) => tx.send(input),
      send: {
        intent: parcel,
        retry: { kind: 'repeatable' },
        waitMs: 0,
        attempt: async (intent) => {
          posted.push(intent.name);

          await courier.promise;

          throw new Error('the post office did not answer');
        },
        record: () => Promise.resolve(done(null)),
      },
    });

    const write = kit.operation({
      description: 'Writes a letter.',
      input: parcel,
      output: z.null(),
      impact,
      describe: () => ({ sentence: 'Write a letter.', fields: [] }),
      apply: (tx, input) => tx.send(input),
      send: {
        intent: parcel,
        retry: { kind: 'never' },
        waitMs: 0,
        attempt: async (intent) => {
          written.push(intent.name);

          await courier.promise;

          throw new Error('the post office did not answer');
        },
        record: () => Promise.resolve(done(null)),
      },
    });

    const plant = kit.operation({
      description: 'Plants a seed.',
      input: parcel,
      output: z.null(),
      impact: () => ({ ...changes, undoable: true }),
      describe: () => ({ sentence: 'Plant a seed.', fields: [] }),
      apply: (_tx, input) => {
        planted.push(input.name);

        return done(null);
      },
    });

    const retire = kit.operation({
      description: 'Ends the lifetime of a helper.',
      input: z.object({ lifetimeID: z.string() }),
      output: z.null(),
      impact: () => ({ ...changes, undoable: true }),
      describe: () => ({ sentence: 'Retire a helper.', fields: [] }),
      apply: async (tx, input) => {
        await tx.stopCause({ type: 'garden.helper', id: input.lifetimeID });

        return done(null);
      },
    });

    const operations = {
      'garden.ship': ship,
      'garden.post': post,
      'garden.write': write,
      'garden.plant': plant,
      'garden.retire': retire,
    };

    return kit.feature({ operations });
  };

  const host = await startTestHost({
    features: [buildGarden()],
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      const isAsked = input.operation === 'garden.plant' && input.check.kind === 'new';
      const reason = { text: `ruled on ${input.operation}`, credits: [] };

      return Promise.resolve({ kind: isAsked ? 'ask' : 'allow', reason });
    },
    findActor: (actorID) => added.get(actorID) ?? { state: 'missing' },
  });

  const actor = { id: 'helper-1', label: 'Fern' };

  added.set(actor.id, { state: 'active', actor, lifetime: { type: 'garden.helper', id: 'h1' } });

  const owner = host.capability();

  return {
    shipped,
    probed,
    posted,
    written,
    planted,
    host,
    owner,
    buildGarden,
    answerCourier: courier.resolve,
    answerCard: async (choice: string) => {
      const open = await owner.act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', `the questions read, got ${open.kind}`);

      const [card] = open.value;

      invariant(card?.description.kind === 'drawn', 'the card has a description');

      return owner.act('kernel.answer', {
        questionID: card.id,
        choice,
        seenDescriptionVersion: card.description.version,
      });
    },
    readResult: async (actionID: ActionID) => {
      const read = await owner.act('kernel.result', { actionID });

      invariant(read.kind === 'done', `the result reads, got ${read.kind}`);

      return read.value.result;
    },
    buildHelper: () =>
      host.host.capability(actor, ['garden.ship', 'garden.post', 'garden.write', 'garden.plant']),
    stopLifetime: () => owner.act('garden.retire', { lifetimeID: 'h1' }),

    // What the lookup says after the helper's grant is narrowed, or after it is retired and restored.
    replaceLifetime: () => {
      added.set(actor.id, {
        state: 'active',
        actor,
        lifetime: { type: 'garden.helper', id: 'h2' },
      });
    },
    retireHelper: () => {
      added.set(actor.id, { state: 'retired', actor });
    },
    loseHelper: () => {
      added.delete(actor.id);
    },
  };
}

test.each([
  {
    change: 'its lifetime is replaced',
    end: 'sent',
    isRetired: false,
    probes: 0,
    result: { kind: 'done', value: null, sources: [] },
  },
  {
    change: 'its lifetime is replaced',
    end: 'lost',
    isRetired: false,
    probes: 1,
    result: { kind: 'done', value: null, sources: [] },
  },
  {
    change: 'its lifetime is replaced',
    end: 'working',
    isRetired: false,
    probes: 0,
    result: {
      kind: 'sent',
      outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true },
      sources: [],
    },
  },
  {
    change: 'the helper is retired',
    end: 'sent',
    isRetired: true,
    probes: 0,
    result: { kind: 'done', value: null, sources: [] },
  },
  {
    change: 'the helper is retired',
    end: 'lost',
    isRetired: true,
    probes: 1,
    result: { kind: 'done', value: null, sources: [] },
  },
  {
    change: 'the helper is retired',
    end: 'working',
    isRetired: true,
    probes: 0,
    result: {
      kind: 'sent',
      outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true },
      sources: [],
    },
  },
] as const)(
  'it records a send that ends $end after $change while it is out, and sends it once',
  async (row) => {
    const ctx = await setupTest();
    const asked = await ctx.buildHelper().act('garden.ship', { name: 'box' });

    invariant(asked.kind === 'sending', `the parcel goes out, got ${asked.kind}`);

    await waitFor(() => {
      expect(ctx.shipped).toStrictEqual(['box']);
    });

    await ctx.stopLifetime();

    (row.isRetired ? ctx.retireHelper : ctx.replaceLifetime)();

    ctx.answerCourier(row.end);

    await waitFor(async () => {
      ctx.host.clock.advance(60_000);

      const result = await ctx.readResult(asked.actionID);

      expect(result?.kind).not.toBe('sending');
    });

    const result = await ctx.readResult(asked.actionID);

    expect({ result, shipped: ctx.shipped, probes: ctx.probed.length }).toStrictEqual({
      result: { ...row.result, actionID: asked.actionID },
      shipped: ['box'],
      probes: row.probes,
    });
  },
);

test.each([
  {
    name: 'records what a probe finds for a parcel',
    operation: 'garden.ship',
    result: { kind: 'done', value: null },
    probes: 1,
  },
  {
    name: 'gives up a postcard it may send again, with no probe,',
    operation: 'garden.post',
    result: { kind: 'sent', outcome: { kind: 'abandoned', by: 'stop' } },
    probes: 0,
  },
] as const)(
  'it $name that a crash cut before the lifetime was replaced, and sends it once',
  async (row) => {
    const ctx = await setupTest();
    const asked = await ctx.buildHelper().act(row.operation, { name: 'box' });

    invariant(asked.kind === 'sending', `it goes out, got ${asked.kind}`);

    await waitFor(() => {
      expect([...ctx.shipped, ...ctx.posted]).toStrictEqual(['box']);
    });

    await ctx.stopLifetime();

    ctx.replaceLifetime();

    const next = await ctx.host.crash([ctx.buildGarden()]);

    await waitFor(async () => {
      next.clock.advance(60_000);

      const read = await next.capability().act('kernel.result', { actionID: asked.actionID });

      expect(read).not.toMatchObject({ value: { result: { kind: 'sending' } } });
    });

    const read = await next.capability().act('kernel.result', { actionID: asked.actionID });

    expect(read).toMatchObject({ value: { result: row.result } });

    expect({
      sends: [...ctx.shipped, ...ctx.posted],
      probes: ctx.probed.length,
    }).toStrictEqual({ sends: ['box'], probes: row.probes });
  },
);

test('it gives up a queued retry, and repeats nothing, once the lifetime is replaced', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.post', { name: 'card' });

  invariant(asked.kind === 'sending', `the card goes out, got ${asked.kind}`);

  ctx.answerCourier('lost');

  // The retry is queued for later once the first attempt has no answer.
  await waitFor(async () => {
    const read = await ctx.owner.act('kernel.result', { actionID: asked.actionID });

    expect({ read, posted: ctx.posted }).toMatchObject({
      read: { value: { result: { kind: 'sending' } } },
      posted: ['card'],
    });
  });

  await ctx.stopLifetime();

  ctx.replaceLifetime();

  await waitFor(async () => {
    ctx.host.clock.advance(3_600_000);

    const read = await ctx.owner.act('kernel.result', { actionID: asked.actionID });

    expect(read).not.toMatchObject({ value: { result: { kind: 'sending' } } });
  });

  expect(ctx.posted).toStrictEqual(['card']);
});

test('it keeps the record of a send waiting while the replaced lifetime has not been stopped', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.ship', { name: 'box' });

  invariant(asked.kind === 'sending', `the parcel goes out, got ${asked.kind}`);

  await waitFor(() => {
    expect(ctx.shipped).toStrictEqual(['box']);
  });

  ctx.replaceLifetime();
  ctx.answerCourier('lost');

  await waitFor(async () => {
    const read = await ctx.owner.act('kernel.result', { actionID: asked.actionID });

    expect(read).toMatchObject({ value: { result: { kind: 'sending' } } });
  });

  ctx.host.clock.advance(3_600_000);

  await ctx.host.runWorker('kernel.due');

  expect({ shipped: ctx.shipped, probed: ctx.probed }).toStrictEqual({
    shipped: ['box'],
    probed: [],
  });
});

test('it keeps the record of a send waiting while the lookup has no entry for the helper', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.ship', { name: 'box' });

  invariant(asked.kind === 'sending', `the parcel goes out, got ${asked.kind}`);

  await waitFor(() => {
    expect(ctx.shipped).toStrictEqual(['box']);
  });

  await ctx.stopLifetime();

  ctx.loseHelper();
  ctx.answerCourier('lost');

  await waitFor(async () => {
    const read = await ctx.owner.act('kernel.result', { actionID: asked.actionID });

    expect(read).toMatchObject({ value: { result: { kind: 'sending' } } });
  });

  ctx.host.clock.advance(3_600_000);

  expect(ctx.probed).toStrictEqual([]);
});

test('it revokes a capability and an approval of a replaced lifetime, and runs neither', async () => {
  const ctx = await setupTest();

  const cached = ctx.buildHelper();

  const asked = await cached.act('garden.plant', { name: 'leek' });

  invariant(asked.kind === 'asked', `the plant asks, got ${asked.kind}`);

  await ctx.stopLifetime();

  ctx.replaceLifetime();

  const sent = await cached.act('garden.ship', { name: 'box' });
  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  await ctx.host.runWorker('kernel.due');

  const result = await ctx.owner.act('kernel.result', { actionID: asked.actionID });

  expect({ sent, shipped: ctx.shipped, planted: ctx.planted }).toStrictEqual({
    sent: { kind: 'revoked', cause: { type: 'garden.helper', id: 'h1' } },
    shipped: [],
    planted: [],
  });

  expect({ questions, result }).toMatchObject({
    questions: { value: [] },
    result: {
      value: {
        result: { kind: 'withdrawn', by: { kind: 'stop', cause: { type: 'garden.helper' } } },
      },
    },
  });
});

test('it gives up work that was still going on when the lifetime was replaced', async () => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.ship', { name: 'box' });

  invariant(asked.kind === 'sending', `the parcel goes out, got ${asked.kind}`);

  ctx.answerCourier('working');

  await waitFor(async () => {
    const recorded = await ctx.host.readKindPayloads('kernel.send-working');

    expect(recorded).toHaveLength(1);
  });

  await ctx.stopLifetime();

  ctx.replaceLifetime();

  await waitFor(async () => {
    ctx.host.clock.advance(60_000);

    const result = await ctx.readResult(asked.actionID);

    expect(result?.kind).not.toBe('sending');
  });

  const result = await ctx.readResult(asked.actionID);

  expect({ result, shipped: ctx.shipped }).toStrictEqual({
    result: {
      kind: 'sent',
      actionID: asked.actionID,
      outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true },
      sources: [],
    },
    shipped: ['box'],
  });
});

test.each([
  {
    name: 'records that a letter happened, on your word,',
    choice: 'happened',
    answered: { kind: 'answered', result: { kind: 'done' } },
    state: 'done',
  },
  {
    name: 'drops a letter, on your word,',
    choice: 'drop',
    answered: {
      kind: 'answered',
      result: { kind: 'sent', outcome: { kind: 'abandoned', by: 'owner' } },
    },
    state: 'abandoned',
  },
  {
    name: 'keeps your choice to send a letter again waiting',
    choice: 'retry',
    answered: { kind: 'held', by: [{ reason: 'kernel.unresolved-actor' }] },
    state: 'unknown',
  },
])('it $name after the lifetime is replaced, and sends it once', async (row) => {
  const ctx = await setupTest();
  const asked = await ctx.buildHelper().act('garden.write', { name: 'note' });

  invariant(asked.kind === 'sending', `the letter goes out, got ${asked.kind}`);

  await waitFor(() => {
    expect(ctx.written).toStrictEqual(['note']);
  });

  await ctx.stopLifetime();

  ctx.replaceLifetime();
  ctx.answerCourier('lost');

  await waitFor(async () => {
    const open = await ctx.owner.act('kernel.questions', { state: 'open' });

    expect(open).toMatchObject({ value: [{ actionID: asked.actionID }] });
  });

  const answered = await ctx.answerCard(row.choice);

  ctx.host.clock.advance(3_600_000);

  await ctx.host.runWorker('kernel.due');

  const letter = await readTestKernel(ctx.host, (_context, ktx) =>
    ktx.db
      .selectFrom('kernel_sends')
      .select('state')
      .where('action_id', '=', asked.actionID)
      .executeTakeFirstOrThrow(),
  );

  expect({ answered, letter }).toMatchObject({
    answered: { value: row.answered },
    letter: { state: row.state },
  });

  expect(ctx.written).toStrictEqual(['note']);
});
