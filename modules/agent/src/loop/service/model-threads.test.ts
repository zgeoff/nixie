import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { Scope, WiredTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { messages, text, threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import type { ToolUse } from '../../types.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';
import { agent } from './agent.ts';
import { modelThreads } from './model-threads.ts';

interface GardenScope extends Scope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: 'garden.run';
}

async function setupTest() {
  const scripted = buildScriptedProvider();
  const refused: string[] = [];

  const refuseTool = (used: ToolUse) => {
    refused.push(used.name);

    return Promise.reject(new Error('the garden has no tools'));
  };

  const ends: string[] = [];

  const build = () => {
    const kit = defineFeature<object>()({
      name: 'garden',
      subjects: { run: {} },
      migrations: [],
      uses: {
        threads: messages({}),
        work: modelThreads<GardenScope>({
          slots: 1,
          system: () => Promise.resolve('You tend a garden.'),
          turnEnded: (_tx, end) => {
            ends.push(end.outcome);

            return Promise.resolve();
          },
        }),
      },
    });

    const service = threads({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => ['agent.transcript'],
      exchange: { limit: 4, tells: 'bed' },
    });

    const running = agent({
      harness: () => scripted.provider,
      readModel: () =>
        Promise.resolve({ profile: null, contextWindow: 100_000, send: () => fetch('') }),
      surface: () => ({
        tools: () => ({ specs: () => Promise.resolve([]), use: refuseTool }),
        wordMessage: (message) =>
          Promise.resolve({
            messageID: message.id,
            atMs: message.atMs,
            from: 'owner',
            text: text.is(message) ? (message.value?.text ?? null) : null,
            source: { type: 'threads.message', id: message.id },
          }),
      }),
      context: () => Promise.resolve([]),
      zone: 'UTC',
      ownerName: 'Robin',
    });

    return { kit, feature: kit.feature({ operations: {} }), services: [service, running] as const };
  };

  const garden = build();

  const testHost = await startTestHost({
    features: [garden.feature],
    services: garden.services,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    workers: 'running',
  });

  const inGarden = (work: (wired: WiredTx) => Promise<unknown>) =>
    testHost.write(garden.feature, async (tx) => {
      await work(tx.wired);
    });

  await inGarden(async (wired) => {
    const work = garden.kit.uses.work;

    await work.open(wired, { id: 'bed', name: 'Bed', cause: [] });
    await work.begin(wired, 'bed', { run: { type: 'garden.run', id: 'run-1' } });
  });

  return {
    ends,
    requests: scripted.requests,
    script: scripted.push,
    clock: testHost.clock,
    tell: (words: string) =>
      inGarden((wired) =>
        garden.kit.uses.threads.deliver(wired, 'bed', 'text', {
          key: words,
          value: { text: words, files: [] },
          copies: [],
          wake: true,
        }),
      ),
    interrupt: () => inGarden((wired) => garden.kit.uses.work.interrupt(wired, 'bed')),
    readKinds: async () => {
      const read = await testHost.capability().act('agent.transcript', { threadID: 'bed' });

      return read.kind === 'done' ? read.value.map((entry) => entry.kind) : [];
    },
  };
}

test('it cuts the request of an interrupted turn, keeps the run, and goes on with the next message', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Digging now', gate: new Promise(() => {}) }, { text: 'Dug.' });

  await ctx.tell('Dig the north bed');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.interrupt();

  await waitFor(() => {
    expect(ctx.ends).toStrictEqual(['interrupted']);
  });

  await ctx.tell('Only the edge');

  await waitFor(() => {
    expect(ctx.ends).toStrictEqual(['interrupted', 'finished']);
  });

  const kinds = await ctx.readKinds();

  expect(kinds.filter((kind) => kind === 'interrupt')).toHaveLength(1);
});

test('it ends an interrupted turn at once while it waits to ask the model again', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } });

  await ctx.tell('Dig the north bed');

  await waitFor(async () => {
    const kinds = await ctx.readKinds();

    expect(kinds).toContain('request-ended');
  });

  await waitForQuiet();

  await ctx.interrupt();

  await waitFor(() => {
    expect(ctx.ends).toStrictEqual(['interrupted']);
  });

  expect(ctx.requests).toHaveLength(1);
});
