import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { buildBench, buildDesk } from '@heynixie/threads/test-utils';
import { createSurfaceHost } from '../../loop/test-utils/index.ts';
import { createWordingFaults } from '../create-wording-faults.ts';
import { createToolWords } from '../list/create-tool-words.ts';
import { makeMessageWording } from './make-message-wording.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const past: Message[] = [];
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });

  // Hears one sentence of the user's on a call.
  const bench = buildBench({
    runStep: async (step) => {
      const unread = await step.unread();

      await step.commit(async (tx) => {
        await tx.take(unread);
        await tx.hear({ text: 'Water the beans.' });
        await tx.say({ text: 'The beans and', isCutShort: true });
      });

      const heard = await step.readPast(null, 10);

      past.push(...heard);
    },
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: assistant.id,
    isUserMessage: (id) => id === user.id,
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [bench.feature, desk.feature],
    services: [service],
    actors: [user, assistant],
  });

  await host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id: 'call', cause: [] }));
  await host.capability().actByName('desk.post', { threadID: 'call', words: 'Ring me.' });
  await host.runWorker('threads.bench-1');

  const wordMessage = makeMessageWording({
    host: createSurfaceHost({ host: host.host, zone: 'Europe/London' }),
    options: {
      ownerName: 'Robin',
    },
    faults: createWordingFaults(() => {}),
    tools: createToolWords({ findListing: () => null, log: () => {} }, {}),
  });

  const reader = { threadID: 'call', findListing: () => null };

  return {
    readWorded: () =>
      host.host.readPorts((wired) =>
        Promise.all(past.map((message) => wordMessage(wired, message, reader))),
      ),
  };
}

test('it words what a call heard as spoken by the user, and what it said as cut short', async () => {
  const ctx = await setupTest();
  const worded = await ctx.readWorded();

  expect(worded).toMatchObject([
    { from: 'owner', text: 'Ring me.' },
    { from: 'owner', text: 'Water the beans.', isSpoken: true },
    { from: 'assistant', text: 'The beans and', isCutShort: true },
  ]);
});
