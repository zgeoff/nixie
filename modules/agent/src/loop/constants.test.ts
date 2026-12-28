import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { ActionResult } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CUT_ACTION_TEXT, LOST_RESULT_TEXTS } from './constants.ts';

async function setupTest() {
  const hooks: { digging: () => Promise<void> } = { digging: () => Promise.resolve() };

  const build = () => {
    const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

    const dig = kit.operation({
      description: 'Digs a bed.',
      input: z.object({}),
      output: z.string(),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Dig a bed', fields: [] }),
      prepare: () => hooks.digging(),
      apply: () => done('dug'),
    });

    return kit.feature({ operations: { 'shed.dig': dig } });
  };

  const testHost = await startTestHost({ features: [build()], resultsKeptMs: 1000 });

  return {
    ...testHost,
    hooks,
    you: testHost.capability(),
    crash: () => testHost.crash([build()]),
    readReason: (result: ActionResult) => (result.kind === 'failed' ? result.reason : result.kind),
  };
}

test('it holds what the kernel says of an action that a crash cut', async () => {
  const ctx = await setupTest();

  const reached = Promise.withResolvers<void>();

  ctx.hooks.digging = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  void ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  await reached.promise;

  const next = await ctx.crash();
  const repeat = await next.capability().act('shed.dig', {}, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBe(CUT_ACTION_TEXT);
});

test('it holds what the kernel says of a forgotten action', async () => {
  const ctx = await setupTest();
  const dug = await ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  invariant('actionID' in dug, 'only a recorded action can be forgotten');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: dug.actionID } });

  const repeat = await ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBeOneOf([...LOST_RESULT_TEXTS]);
});

test('it holds what the kernel says of a result that expired', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  ctx.clock.advance(1000);

  await ctx.runWorker('kernel.result-expiry');

  const repeat = await ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBeOneOf([...LOST_RESULT_TEXTS]);
});
