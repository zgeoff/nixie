import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeActionThreadRead } from './make-action-thread-read.ts';

// The read over a real kernel's actions, with calls answering as it would for a call's own thread.
async function setupTest() {
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [] });

  const water = kit.operation({
    description: 'Waters the beds.',
    input: z.object({}),
    output: z.object({ actionID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Water the beds', fields: [] }),
    apply: (tx) => Promise.resolve(done({ actionID: tx.action.id })),
  });

  const ports = createKernelPorts();
  const actor = { id: 'gardener', label: 'the gardener' };
  const call: { hasEnded: boolean } = { hasEnded: false };

  const readActionThread = makeActionThreadRead({
    readActionWork: ports.readActionWork,
    readAskingCall: (_wired, action) => {
      const isCall = action.cause.some((subject) => subject.id === 'call-on-the-gate');
      const asking = isCall ? { hasEnded: call.hasEnded, agentInboxID: 'allotment' } : null;

      return Promise.resolve(asking);
    },
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'garden.water': water } })],
    services: [
      threads.create({
        capability: ports.capability,
        worker: actor.id,
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 4 },
      }),
    ],
    actors: [actor],
    ports,
  });

  return {
    call,

    // Acts in the thread, or in none for null, and reads where the news of that act goes.
    readThreadOfActIn: async (threadID: string | null) => {
      const cause = threadID === null ? [] : [{ type: 'threads.thread' as const, id: threadID }];
      const caller = testHost.host.capability(actor, ['garden.water'], { cause });

      const watered = await caller.act('garden.water', {});

      invariant(watered.kind === 'done', 'the beds are watered');

      return testHost.host.writePorts((wired) =>
        readActionThread(wired, toTagged<ActionID>(watered.value.actionID)),
      );
    },
  };
}

test('it gives the thread that the action came from', async () => {
  const ctx = await setupTest();
  const heard = await ctx.readThreadOfActIn('orchard');

  expect(heard).toBe('orchard');
});

test('it gives a call that still runs its own thread', async () => {
  const ctx = await setupTest();
  const heard = await ctx.readThreadOfActIn('call-on-the-gate');

  expect(heard).toBe('call-on-the-gate');
});

test('it gives a call that ended the inbox of the agent in the thread it came from', async () => {
  const ctx = await setupTest();

  ctx.call.hasEnded = true;

  const heard = await ctx.readThreadOfActIn('call-on-the-gate');

  expect(heard).toBe('allotment');
});

test('it gives null for an action that no thread caused', async () => {
  const ctx = await setupTest();
  const heard = await ctx.readThreadOfActIn(null);

  expect(heard).toBeNull();
});
