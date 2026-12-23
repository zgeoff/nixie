import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { sandboxes } from '../../sandboxes.ts';
import { createFakeRuntime, createStudio } from '../../test-utils/index.ts';

// A studio whose desktop stays awake for half an hour after the last one closes it.
async function setupTest() {
  const fake = createFakeRuntime();
  const studio = createStudio({ image: 'studio:1', idleMs: 30 * 60_000 });

  const host = await startTestHost({
    features: [studio.feature],
    services: [sandboxes.create({ runtime: fake.runtime, onFailure: () => {} })],
  });

  // Each step the runtime was asked for.
  const steps: string[] = [];

  fake.at = (moment) => {
    steps.push(moment);

    return Promise.resolve();
  };

  return {
    steps,
    desktop: studio.desktop,
    clock: host.clock,
    cleanUp: () => host.runWorker('sandboxes.clean-up'),
    remove: () => host.write(studio.feature, (tx) => studio.remove(tx.wired)),
    listHeld: () =>
      [...fake.held.values()].map((sandbox) => (sandbox.isAwake ? 'awake' : 'asleep')),
  };
}

test('it keeps a sandbox as it was for the next open within the idle time', async () => {
  const ctx = await setupTest();
  const one = await ctx.desktop.open('main');

  await one.close();

  ctx.clock.advance(30 * 60_000 - 1);

  await waitForQuiet();

  const two = await ctx.desktop.open('main');

  // The first idle time would have ended here.
  ctx.clock.advance(1);

  await waitForQuiet();

  expect({
    isSame: one.sandboxID === two.sandboxID,
    steps: ctx.steps,
    held: ctx.listHeld(),
  }).toStrictEqual({
    isSame: true,
    steps: ['create', 'created'],
    held: ['awake'],
  });
});

test('it puts a sandbox to sleep once the idle time after the last close is over', async () => {
  const ctx = await setupTest();
  const one = await ctx.desktop.open('main');

  await one.close();

  ctx.clock.advance(15 * 60_000);

  const two = await ctx.desktop.open('main');

  await two.close();

  ctx.clock.advance(30 * 60_000 - 1);

  await waitForQuiet();

  const before = ctx.listHeld();

  ctx.clock.advance(1);

  await waitForQuiet();

  expect({ before, after: ctx.listHeld() }).toStrictEqual({
    before: ['awake'],
    after: ['asleep'],
  });
});

test('it opens a new sandbox for a key given up during the idle time, and the clean-up takes the old one', async () => {
  const ctx = await setupTest();
  const one = await ctx.desktop.open('main');

  await one.close();
  await ctx.remove();

  const two = await ctx.desktop.open('main');

  await ctx.cleanUp();

  ctx.clock.advance(30 * 60_000);

  await waitForQuiet();

  expect({
    isNew: two.isNew,
    isSame: one.sandboxID === two.sandboxID,
    held: ctx.listHeld(),
  }).toStrictEqual({
    isNew: true,
    isSame: false,
    held: ['awake'],
  });
});
