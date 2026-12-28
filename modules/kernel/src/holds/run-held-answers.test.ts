import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';

async function setupTest() {
  const bedSchema = z.object({ bed: z.string() });
  const fetched: string[] = [];
  const sown: string[] = [];

  // How the fetch of each bed's seeds ends; at once for a bed with none.
  const fetches = new Map<string, Promise<void>>();

  // The actors whose chain of callers can't be resolved.
  const unresolved = new Set<string>();

  // The actors whose chain of callers the host fails to read.
  const unreadable = new Set<string>();

  // The lines that say a worker failed.
  const failed: object[] = [];

  const build = () => {
    const kit = defineFeature<Record<string, never>>()({
      name: 'garden',
      subjects: {},
      migrations: [],
    });

    return kit.feature({
      operations: {
        'garden.sow': kit.operation({
          description: 'Sows a bed once its seeds are fetched.',
          input: bedSchema,
          output: bedSchema,
          impact: () => ({
            changesData: true,
            undoable: true,
            destinations: [],
            widensAccess: false,
          }),
          describe: (input) => ({ sentence: `Sow ${input.bed}.`, fields: [] }),
          prepare: async (input, context) => {
            fetched.push(input.bed);

            const cut = Promise.withResolvers<never>();

            context.signal.addEventListener('abort', () => {
              cut.reject(new Error('the fetch was cut off'));
            });

            await Promise.race([fetches.get(input.bed), cut.promise]);
          },
          apply: (_tx, input) => {
            sown.push(input.bed);

            return Promise.resolve(done(input));
          },
        }),
      },
    });
  };

  const first = await startTestHost({
    features: [build()],
    workers: 'running',
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.check.kind === 'new' && input.operation === 'garden.sow' ? 'ask' : 'allow',
        reason: { text: 'as set', credits: [] },

        // Only the card for leeks expires.
        ...(bedSchema.safeParse(input.input).data?.bed === 'leeks' ? { expiresAtMs: 600_000 } : {}),
      }),
    actors: [
      { id: 'owner', label: 'Ash' },
      { id: 'helper', label: 'Fern' },
    ],
    readIsWorkResolved: (_wired, work) =>
      unreadable.has(work.actor.id)
        ? Promise.reject(new Error('the chain can not be read'))
        : Promise.resolve(!unresolved.has(work.actor.id)),
    log: (event, fields) => {
      if (event === 'kernel.worker_failed') {
        failed.push({ worker: fields?.['worker'] });
      }
    },
  });

  const helper = () => first.host.capability({ id: 'helper', label: 'Fern' }, ['garden.sow']);

  return {
    fetched,
    sown,
    fetches,
    unresolved,
    unreadable,
    failed,
    clock: first.clock,
    owner: () => first.capability(),
    askAsHelper: (bed: string) => helper().act('garden.sow', { bed }),

    // Asks to sow each bed, then approves every card while nixie is paused.
    approveWhilePaused: async (beds: readonly string[]) => {
      const you = first.capability();

      for (const bed of beds) {
        await you.act('garden.sow', { bed });
      }

      await you.act('kernel.pause', {});

      const listed = await you.act('kernel.questions', { state: 'open' });

      const questions = listed.kind === 'done' ? listed.value : [];

      for (const question of questions) {
        const description = question.description;

        invariant(description.kind === 'drawn', 'each card has its description');

        await you.act('kernel.answer', {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: description.version,
        });

        // The approvals are given again in the order of their times.
        first.clock.advance(1);
      }
    },
    resume: () => first.capability().act('kernel.resume', {}),
    stop: () => first.host.stop({ graceMs: 30_000 }),
    restart: () => first.restart([build()]),
    startAgain: () => first.restart([build()]),
  };
}

test('it begins no other held approval once nixie begins to stop, and runs it after the next start', async () => {
  const ctx = await setupTest();

  const beans = Promise.withResolvers<void>();

  ctx.fetches.set('beans', beans.promise);

  await ctx.approveWhilePaused(['beans', 'peas']);
  await ctx.resume();

  await waitFor(() => {
    expect(ctx.fetched).toStrictEqual(['beans']);
  });

  const stopping = ctx.stop();

  beans.resolve();

  await stopping;

  const atStop = { fetched: [...ctx.fetched], sown: [...ctx.sown] };

  await ctx.startAgain();

  await waitFor(() => {
    expect(ctx.sown).toStrictEqual(['beans', 'peas']);
  });

  expect(atStop).toStrictEqual({ fetched: ['beans'], sown: ['beans'] });
});

test('it keeps a held approval that waits behind another when the grace of a stop runs out', async () => {
  const ctx = await setupTest();

  const beans = Promise.withResolvers<void>();
  const peas = Promise.withResolvers<void>();

  ctx.fetches.set('beans', beans.promise);
  ctx.fetches.set('peas', peas.promise);

  await ctx.approveWhilePaused(['beans', 'peas']);
  await ctx.resume();

  await waitFor(() => {
    expect(ctx.fetched).toStrictEqual(['beans']);
  });

  const stopping = ctx.stop();

  ctx.clock.advance(29_000);
  beans.resolve();

  await waitForQuiet();

  // The grace, then the wait for the workers that it cuts off.
  ctx.clock.advance(1000);

  await waitForQuiet();

  ctx.clock.advance(10_000);

  await stopping;

  peas.resolve();

  const again = await ctx.startAgain();

  await waitForQuiet();

  const page = await again.capability().act('kernel.activity', {});

  const records = page.kind === 'done' ? page.value.records : [];

  const results = records
    .filter((record) => record.operation === 'garden.sow')
    .map((record) => record.result);

  expect({ sown: ctx.sown, results }).toStrictEqual({
    sown: ['beans', 'peas'],
    results: ['done', 'done'],
  });
});

test('it goes on with other due work while an approval waits for who asked, and prepares it once', async () => {
  const ctx = await setupTest();

  const beans = Promise.withResolvers<void>();

  ctx.fetches.set('beans', beans.promise);

  await ctx.askAsHelper('beans');
  await ctx.approveWhilePaused(['peas']);
  await ctx.resume();

  await waitFor(() => {
    expect(ctx.fetched).toStrictEqual(['beans']);
  });

  const leeks = await ctx.owner().act('garden.sow', { bed: 'leeks' });

  invariant(leeks.kind === 'asked', `the leeks ask, got ${leeks.kind}`);

  ctx.unresolved.add('helper');
  beans.resolve();

  await waitFor(() => {
    expect(ctx.sown).toStrictEqual(['peas']);
  });

  await waitFor(async () => {
    ctx.clock.advance(60_000);

    const expired = await ctx.owner().act('kernel.questions', { state: 'expired' });

    invariant(expired.kind === 'done', `the questions read, got ${expired.kind}`);

    expect(expired.value.map((question) => question.id)).toStrictEqual([leeks.questionID]);
  });

  const whileUnresolved = [...ctx.sown];

  ctx.unresolved.clear();

  await waitFor(() => {
    ctx.clock.advance(250);

    expect(ctx.sown).toStrictEqual(['peas', 'beans']);
  });

  expect({ whileUnresolved, fetched: ctx.fetched }).toStrictEqual({
    whileUnresolved: ['peas'],
    fetched: ['beans', 'peas'],
  });
});

test("it reports a commit that fails once a waiting approval is off the loop's round", async () => {
  const ctx = await setupTest();

  const beans = Promise.withResolvers<void>();

  ctx.fetches.set('beans', beans.promise);

  await ctx.askAsHelper('beans');
  await ctx.approveWhilePaused(['peas']);
  await ctx.resume();

  await waitFor(() => {
    expect(ctx.fetched).toStrictEqual(['beans']);
  });

  ctx.unresolved.add('helper');
  beans.resolve();

  await waitFor(() => {
    expect(ctx.sown).toStrictEqual(['peas']);
  });

  ctx.unreadable.add('helper');

  await waitFor(() => {
    ctx.clock.advance(250);

    expect(ctx.failed).toStrictEqual([{ worker: 'kernel.due' }]);
  });

  expect(ctx.sown).toStrictEqual(['peas']);
});

test('it records a held approval as begun when nixie stops while it waits for who asked', async () => {
  const ctx = await setupTest();

  const beans = Promise.withResolvers<void>();

  ctx.fetches.set('beans', beans.promise);

  const asked = await ctx.askAsHelper('beans');

  invariant(asked.kind === 'asked', `the beans ask, got ${asked.kind}`);

  await ctx.approveWhilePaused(['peas']);
  await ctx.resume();

  await waitFor(() => {
    expect(ctx.fetched).toStrictEqual(['beans']);
  });

  ctx.unresolved.add('helper');
  beans.resolve();

  await waitFor(() => {
    expect(ctx.sown).toStrictEqual(['peas']);
  });

  const next = await ctx.restart();
  const recorded = await next.capability().act('kernel.result', { actionID: asked.actionID });

  invariant(recorded.kind === 'done', `the result reads, got ${recorded.kind}`);

  // A failure is all the test decides of what the next start recorded.
  expect(recorded.value.result).toMatchObject({
    kind: 'failed',
    reason: expect.stringContaining('nixie stopped after it began this approved action'),
  });

  expect({ sown: ctx.sown, fetched: ctx.fetched }).toStrictEqual({
    sown: ['peas'],
    fetched: ['beans', 'peas'],
  });
});
