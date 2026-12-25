import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  // Holds the prepare of a stuck gate until the test ends.
  const reached = Promise.withResolvers<void>();
  const stuck = Promise.withResolvers<void>();

  const kit = defineFeature<object>()({
    name: 'gate',
    subjects: { shift: { shortIDPrefix: 'shf', forget: 'plain' } },
    migrations: [],
  });

  const open = kit.operation({
    description: 'Opens the gate.',
    input: z.object({ width: z.enum(['narrow', 'wide', 'stuck']) }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Open the gate.', fields: [] }),
    prepare: async (input) => {
      if (input.width === 'stuck') {
        reached.resolve();

        await stuck.promise;
      }
    },
    apply: () => done(null),
  });

  const gate = kit.feature({ operations: { 'gate.open': open } });

  const testHost = await startTestHost({
    features: [gate],

    // A wide gate waits for an answer.
    policy: (_wired, action) =>
      Promise.resolve({
        kind: JSON.stringify(action.input).includes('wide') ? 'ask' : 'allow',
        reason: { text: 'the gate has rules', credits: [] },
      }),
  });

  return {
    reached: reached.promise,
    free: stuck.resolve,

    // An action under a key records its start before its prepare.
    openOnce: (shiftID: string, once: string) =>
      testHost
        .capability(['gate.open'], { cause: [{ type: 'gate.shift', id: shiftID }] })
        .act('gate.open', { width: 'stuck' }, { once }),
    open: (shiftID: string, width: 'narrow' | 'wide') =>
      testHost
        .capability(['gate.open'], { cause: [{ type: 'gate.shift', id: shiftID }] })
        .act('gate.open', { width }),
    readCounts: (subjectType: string) =>
      testHost.read(gate, (tx) => tx.readOpenActionCounts(subjectType)),
  };
}

test('it counts the actions of each subject that wait, and gives no entry for one with none', async () => {
  const ctx = await setupTest();

  await ctx.open('early', 'wide');
  await ctx.open('early', 'wide');
  await ctx.open('early', 'narrow');
  await ctx.open('late', 'narrow');

  const counts = await ctx.readCounts('gate.shift');

  expect(counts).toStrictEqual(new Map([['early', 2]]));
});

test("it refuses to count the actions of another owner's subjects", async () => {
  const ctx = await setupTest();

  const read = ctx.readCounts('fence.shift');

  await expect(read).rejects.toThrow();
});

test('it counts an action under a key that has begun and not ended', async () => {
  const ctx = await setupTest();

  const opening = ctx.openOnce('early', 'gate-1');

  await ctx.reached;

  const during = await ctx.readCounts('gate.shift');

  ctx.free();

  await opening;

  expect({ during, after: await ctx.readCounts('gate.shift') }).toStrictEqual({
    during: new Map([['early', 1]]),
    after: new Map(),
  });
});
