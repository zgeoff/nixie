import { expect, onTestFinished, test } from 'bun:test';
import type { PolicyInput, Ruling, SubjectRef } from '@heynixie/kernel';
import { buildMarket, startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { toThreadRef } from '../../to-thread-ref.ts';
import type { ContextSource } from '../../types.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';
import { buildScriptedSurface } from '../test-utils/build-scripted-surface.ts';
import { createStubChat } from '../test-utils/create-stub-chat.ts';
import type { ChatBinding } from '../test-utils/create-stub-chat.ts';
import { pollingLoop } from './polling-loop.ts';

async function setupTest() {
  const scripted = buildScriptedProvider();
  const surface = buildScriptedSurface([]);
  const chat = createStubChat([{ threadID: 'chat' }]);
  const actions: string[] = [];
  const builtAtMs: number[] = [];
  const held: { binding: Omit<ChatBinding, 'capability'> | null } = { binding: null };

  const pickBinding = () => {
    invariant(held.binding !== null, 'the host has not started');

    return held.binding;
  };

  // Opens a stall as the thread's context source, so the action's cause names the thread.
  const openStall: ContextSource = async (query) => {
    const result = await query.act('market.open', { name: 'plums', words: [] });

    invariant(result.kind === 'done', `market.open ended ${result.kind}`);

    actions.push(result.actionID);

    return [];
  };

  const loop = pollingLoop.create({
    actorID: 'owner',
    readModel: () => Promise.resolve({ provider: scripted.provider, contextWindow: 100_000 }),
    readContext: () => [openStall],
    contextOperations: ['market.open'],
    zone: 'UTC',
    ownerName: 'Robin',
    buildSurface: () => surface.tools,
    threads: (context) => ({
      fixed: [
        {
          threadID: 'chat',
          wakesOn: { subjectTypes: ['chat.message'] },
          build: () => {
            builtAtMs.push(context.clock.now());

            chat.bind({
              capability: context.capability('owner', [], [toThreadRef('chat')]),
              read: (work) => pickBinding().read(work),
              write: (work) => pickBinding().write(work),
            });

            const [thread] = chat.threads;

            invariant(thread !== undefined, 'the stub chat has no thread');

            return thread;
          },
        },
      ],
      pools: [],
    }),
  });

  // The cause of each stall the context source opened, as the policy was asked.
  const causes: (readonly SubjectRef[])[] = [];

  const host = await startTestHost({
    features: [chat.feature, buildMarket()],
    services: [loop],
    workers: 'running',
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      if (input.operation === 'market.open' && input.check.kind === 'new') {
        causes.push(input.cause);
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  onTestFinished(() => host.host.stop());

  held.binding = {
    read: (work) => host.read(chat.feature, work),
    write: (work) => host.write(chat.feature, work),
  };

  return {
    requests: scripted.requests,
    actions,
    causes,
    builtAtMs,
    script: scripted.push,
    nowMs: () => host.clock.now(),
    say: (text: string) => chat.say('chat', text),
    readLines: () => chat.readLines('chat'),
    eraseTranscript: () =>
      host.write(chat.feature, (tx) => loop.runtime.eraseTranscript(tx.wired, 'chat')),
    readRecords: () => host.read(loop.owner, (tx) => readThreadRecords(tx, 'chat')),
    readActionPayloads: (actionID: string) => host.readActionPayloads(actionID),
  };
}

test('it answers a message posted while the thread sleeps at once, with no wait for the next poll', async () => {
  const ctx = await setupTest();

  const startedAtMs = ctx.nowMs();

  ctx.script({ text: 'Hello Robin.' }, { text: 'Still here.' });

  await ctx.say('hi');

  await waitFor(async () => {
    const lines = await ctx.readLines();

    expect(lines).toHaveLength(2);
  });

  await ctx.say('are you there?');

  await waitFor(async () => {
    const lines = await ctx.readLines();

    expect(lines).toHaveLength(4);
  });

  const lines = await ctx.readLines();

  expect({ lines, nowMs: ctx.nowMs() }).toStrictEqual({
    lines: [
      { from: 'owner', text: 'hi', isFinal: false },
      { from: 'assistant', text: 'Hello Robin.', isFinal: true },
      { from: 'owner', text: 'are you there?', isFinal: false },
      { from: 'assistant', text: 'Still here.', isFinal: true },
    ],
    nowMs: startedAtMs,
  });
});

test('it builds the fixed thread on its first round, once the host has started', async () => {
  const ctx = await setupTest();

  await waitFor(() => {
    expect(ctx.builtAtMs).toHaveLength(1);
  });

  expect(ctx.builtAtMs).toStrictEqual([ctx.nowMs()]);
});

test("it keeps an action whose cause names the thread when it forgets the thread's transcript", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello Robin.' });

  await ctx.say('hi');

  await waitFor(async () => {
    const lines = await ctx.readLines();

    expect(lines).toHaveLength(2);
  });

  const [actionID = ''] = ctx.actions;

  await ctx.eraseTranscript();

  const records = await ctx.readRecords();
  const payloads = await ctx.readActionPayloads(actionID);

  expect({
    causes: [...new Set(ctx.causes.map((cause) => JSON.stringify(cause)))],
    isErased: records.length > 0 && records.every((record) => record.erased),
    action: payloads.started.kind,
  }).toStrictEqual({
    causes: [JSON.stringify([{ type: 'agent.thread', id: 'chat' }])],
    isErased: true,
    action: 'present',
  });
});
