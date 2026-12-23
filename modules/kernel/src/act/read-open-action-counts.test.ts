import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'gate',
    subjects: { shift: { shortIDPrefix: 'shf' } },
    migrations: [],
  });

  const open = kit.operation({
    description: 'Opens the gate.',
    input: z.object({ width: z.enum(['narrow', 'wide']) }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Open the gate.', fields: [] }),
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
