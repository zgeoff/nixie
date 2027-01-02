import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { Message } from '../types.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });
  const past: Message[] = [];

  // Hears the caller in two slices, and is cut short as it answers.
  const bench = buildBench({
    runStep: async (step) => {
      const unread = await step.unread();

      await step.commit(async (tx) => {
        await tx.take(unread);
        await tx.hear({ text: 'Water the beans.' });
        await tx.hear({ text: 'And the peas.' });
        await tx.say({ text: 'The beans and', isCutShort: true });
      });

      past.push(...(await step.readPast(null, 10)));

      const left = await step.unread();

      past.push(...left);
    },
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [desk.feature, bench.feature],
    services: [service],
    actors: [
      { id: 'user', label: 'User' },
      { id: 'assistant', label: 'Assistant' },
    ],
  });

  await host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id: 'call', cause: [] }));

  const readRecord = (query: Parameters<typeof service.readRecord>[2]) =>
    host.read(desk.feature, async (tx) => {
      const messages = await service.readRecord(tx.wired, 'call', query);

      return messages.map((message) => ({
        from: message.from.kind,
        value: message.value,
        seq: message.seq,
        isCutShort: message.isCutShort === true,
      }));
    });

  return {
    past,
    readRecord,
    take: async () => {
      await host.capability().actByName('desk.post', { threadID: 'call', words: 'Ring me.' });

      return host.runWorker('threads.bench-1');
    },
    forgetSlice: () =>
      host.write(bench.feature, (tx) => tx.forget({ type: 'bench.job', id: 'slice-1' })),
    wasTyped: (text: string) =>
      host.read(desk.feature, (tx) =>
        service.wasTyped(tx.wired, { cause: [{ type: 'threads.thread', id: 'call' }] }, text),
      ),
  };
}

test('it records each slice of speech as heard words of the user, which a step has read already', async () => {
  const ctx = await setupTest();

  await ctx.take();

  const said = ctx.past.map((message) => [message.from.kind, message.value]);

  expect(said).toStrictEqual([
    ['user', { text: 'Ring me.' }],
    ['heard', { text: 'Water the beans.' }],
    ['heard', { text: 'And the peas.' }],
    ['thread', { text: 'The beans and' }],
  ]);
});

test('it reads heard words as the user, and a reply that was cut short as such, between two places of the log', async () => {
  const ctx = await setupTest();

  await ctx.take();

  const all = await ctx.readRecord({ limit: 10 });

  const [, first, second, reply] = all.map((message) => message.seq);

  const own = await ctx.readRecord({ isFromUser: true, limit: 10 });
  const slice = await ctx.readRecord({ fromSeq: first ?? 0, toSeq: second ?? 0, limit: 10 });

  expect({
    own: own.map((message) => message.from),
    slice: slice.map((message) => message.value),
    reply: all.find((message) => message.seq === reply),
  }).toStrictEqual({
    own: ['user', 'heard', 'heard'],
    slice: [{ text: 'Water the beans.' }, { text: 'And the peas.' }],
    reply: {
      from: 'thread',
      value: { text: 'The beans and' },
      seq: expect.any(Number),
      isCutShort: true,
    },
  });
});

test('it never counts heard words as typed', async () => {
  const ctx = await setupTest();

  await ctx.take();

  expect({
    heard: await ctx.wasTyped('Water the beans.'),
    typed: await ctx.wasTyped('Ring me.'),
  }).toStrictEqual({ heard: false, typed: true });
});

test('it keeps heard words once the copy they were made from is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.take();
  await ctx.forgetSlice();

  const record = await ctx.readRecord({ limit: 10 });

  expect(record.map((message) => message.value)).toStrictEqual([
    { text: 'Ring me.' },
    { text: 'Water the beans.' },
    { text: 'And the peas.' },
    { text: 'The beans and' },
  ]);
});
