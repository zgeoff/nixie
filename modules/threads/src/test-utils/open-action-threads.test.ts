import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { threads as threadsService } from '../threads.ts';
import { openActionThreads } from './open-action-threads.ts';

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

  const threads = openActionThreads();
  const actor = { id: 'gardener', label: 'the gardener' };

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'garden.water': water } })],
    services: [
      threadsService.create({
        capability: threads.ports.capability,
        worker: actor.id,
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 4 },
      }),
    ],
    actors: [actor],
    ports: threads.ports,
  });

  return {
    waterAs: async (cause: readonly { type: `${string}.${string}`; id: string }[]) => {
      const caller = testHost.host.capability(actor, ['garden.water'], { cause });

      const watered = await caller.act('garden.water', {});

      invariant(watered.kind === 'done', 'the beds are watered');

      return watered.value.actionID;
    },
    readThread: (actionID: string) =>
      testHost.host.writePorts((wired) =>
        threads.readActionThread(wired, toTagged<ActionID>(actionID)),
      ),
  };
}

test('it gives the thread that the action came from', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.waterAs([{ type: 'threads.thread', id: 'allotment' }]);
  const heard = await ctx.readThread(actionID);

  expect(heard).toBe('allotment');
});

test('it gives null for an action that no thread caused', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.waterAs([]);
  const heard = await ctx.readThread(actionID);

  expect(heard).toBeNull();
});
