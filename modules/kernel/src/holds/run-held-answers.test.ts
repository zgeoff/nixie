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
      }),
  });

  return {
    fetched,
    sown,
    fetches,
    clock: first.clock,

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
