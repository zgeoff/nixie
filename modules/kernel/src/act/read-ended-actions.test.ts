import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const reached = Promise.withResolvers<void>();
  const stuck = Promise.withResolvers<void>();

  const kit = defineFeature<object>()({
    name: 'gate',
    subjects: { shift: { shortIDPrefix: 'shf', forget: 'plain' } },
    migrations: [],
  });

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const opening = z.object({ width: z.enum(['narrow', 'wide', 'stuck']) });
  const call = z.object({ to: z.string() });

  const gate = kit.feature({
    operations: {
      'gate.open': kit.operation({
        description: 'Opens the gate.',
        input: opening,
        output: z.null(),
        impact: () => impact,
        describe: () => ({ sentence: 'Open the gate.', fields: [] }),
        prepare: async (input) => {
          if (input.width === 'stuck') {
            reached.resolve();

            await stuck.promise;
          }
        },
        apply: () => done(null),
      }),
      'gate.call': kit.operation({
        description: 'Calls a guest, and never hears whether it rang.',
        input: call,
        output: z.null(),
        impact: () => ({
          ...impact,
          destinations: [{ kind: 'host', id: 'phone.test' }],
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Call a guest.', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: call,
          retry: { kind: 'never' },
          whenUnknown: 'fail',
          attempt: () => Promise.reject(new Error('the line went dead')),
          record: () => Promise.resolve(),
        },
      }),
    },
  });

  const testHost = await startTestHost({
    features: [gate],

    // A wide gate waits for an answer.
    policy: (_wired, action) =>
      Promise.resolve({
        kind: JSON.stringify(action.input).includes('wide') ? 'ask' : 'allow',
        reason: { text: 'the gate has rules', credits: [] },
      }),
  });

  const capabilityOf = (shiftID: string) =>
    testHost.capability(['gate.open', 'gate.call'], {
      cause: [{ type: 'gate.shift', id: shiftID }],
    });

  return {
    reached: reached.promise,
    free: stuck.resolve,
    open: (shiftID: string, width: 'narrow' | 'wide') =>
      capabilityOf(shiftID).act('gate.open', { width }),
    openStuck: (shiftID: string) =>
      capabilityOf(shiftID).act('gate.open', { width: 'stuck' }, { once: 'gate-1' }),
    call: (shiftID: string) => capabilityOf(shiftID).act('gate.call', { to: 'the guest' }),
    readEnded: (type: string, id: string) =>
      testHost.read(gate, (tx) => tx.readEndedActions({ type, id })),
  };
}

test('it gives the actions of one subject that ended, and none that waits or still runs', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open('early', 'narrow');

  await ctx.open('early', 'wide');
  await ctx.open('late', 'narrow');

  const opening = ctx.openStuck('early');

  await ctx.reached;

  const ended = await ctx.readEnded('gate.shift', 'early');

  ctx.free();

  await opening;

  expect({ opened, ended }).toStrictEqual({
    opened: expect.objectContaining({ kind: 'done', actionID: ended[0]?.id }),
    ended: [{ id: expect.any(String), operation: 'gate.open', state: 'done', sendState: null }],
  });
});

test('it says how the send of an action ended', async () => {
  const ctx = await setupTest();

  await ctx.call('early');

  const ended = await waitFor(async () => {
    const read = await ctx.readEnded('gate.shift', 'early');

    expect(read).not.toBeEmpty();

    return read;
  });

  expect(ended).toStrictEqual([
    { id: expect.any(String), operation: 'gate.call', state: 'sent', sendState: 'failed' },
  ]);
});

test("it refuses to read the actions of another owner's subject", async () => {
  const ctx = await setupTest();

  const read = ctx.readEnded('fence.shift', 'early');

  await expect(read).rejects.toThrow();
});
