import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Policy } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'gate',
    subjects: { rule: { shortIDPrefix: 'rul', forget: 'plain' } },
    migrations: [],
  });

  const open = kit.operation({
    description: 'Opens the gate.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Open the gate.', fields: [] }),
    apply: () => done(null),
  });

  const gate = kit.feature({ operations: { 'gate.open': open } });
  const rule = { id: 'dawn' };

  const policy: Policy = () =>
    Promise.resolve({
      kind: 'allow',
      reason: {
        text: 'a rule allows it',
        credits: [{ item: { type: 'gate.rule', id: rule.id }, version: 3 }],
      },
    });

  const testHost = await startTestHost({ features: [gate], policy, startMs: 1000 });

  return {
    rule,
    clock: testHost.clock,
    open: () => testHost.capability().act('gate.open', {}),
    readCredited: (subjects: readonly SubjectRef[]) =>
      testHost.read(gate, (tx) => tx.readLastCredited(subjects)),
  };
}

test('it gives the newest time each rule decided, and no entry for one that never did', async () => {
  const ctx = await setupTest();

  await ctx.open();

  ctx.clock.advance(5000);

  await ctx.open();

  ctx.rule.id = 'dusk';

  ctx.clock.advance(5000);

  await ctx.open();

  const credited = await ctx.readCredited([
    { type: 'gate.rule', id: 'dawn' },
    { type: 'gate.rule', id: 'dusk' },
    { type: 'gate.rule', id: 'noon' },
  ]);

  expect(credited).toStrictEqual(
    new Map([
      ['dawn', 6000],
      ['dusk', 11_000],
    ]),
  );
});

test("it refuses to say when another owner's subject last decided", async () => {
  const ctx = await setupTest();

  const read = ctx.readCredited([{ type: 'fence.rule', id: 'dawn' }]);

  await expect(read).rejects.toThrow();
});
