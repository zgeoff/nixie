import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { field } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { openTestThread } from '../../test-utils/open-test-thread.ts';
import { systemIDs } from '../system-ids.ts';
import { startInlineNixie } from './start-inline-nixie.ts';
import { writeUnthreadedStore } from './write-unthreaded-store.ts';

function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-unthreaded-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const scripted = buildScriptedProvider();
  const threadID = field.id('conversation.thread').parse('conversation');

  return {
    scripted,
    threadID,
    writeStore: (messages: readonly string[]) => writeUnthreadedStore(folder, messages),

    // Starts nixie on the store, as the upgrade does.
    start: async () => {
      const started = await startInlineNixie(
        {
          dataPath: join(folder, 'nixie.db'),
          rootKeyPath: join(folder, 'root.key'),
          homeZone: 'UTC',
        },
        {
          clock: systemClock,
          ids: systemIDs,
          log: throwHookFailure,
          model: { ...buildScriptedModels(), harness: () => scripted.provider },
        },
      );

      invariant(started.kind === 'started', () => `the start was ${JSON.stringify(started)}`);

      const nixie = started.nixie;

      stack.defer(async () => {
        await nixie.stop({ graceMs: 0 });
      });

      const you = nixie.you;

      return {
        you,
        readThread: async () => {
          const read = await you.act('conversation.read-thread', { threadID });

          invariant(read.kind === 'done', () => `the read ended ${JSON.stringify(read)}`);

          return read.value;
        },
        readDefaultAgentID: async () => {
          const listed = await you.act('agents.list', {});

          invariant(listed.kind === 'done', `the agent list ended ${listed.kind}`);

          const agentID = listed.value.defaultAgentID;

          invariant(agentID !== null, 'nixie has a default agent');

          return agentID;
        },
      };
    },
  };
}

test('it makes one ordinary thread of the old conversation at the next start, which keeps its messages', async () => {
  const ctx = setupTest();

  ctx.scripted.push({ text: 'Both are in.' });

  await ctx.writeStore(['Sow the peas.', 'And the beans.']);

  const nixie = await ctx.start();

  const messages = await waitFor(async () => {
    const thread = await nixie.readThread();

    expect(thread.messages).toHaveLength(3);

    return thread.messages;
  });

  const listed = await nixie.you.act('conversation.list', {});

  invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

  expect({
    threads: listed.value.items.map((item) => ({
      threadID: item.threadID,
      agents: item.participants.map((participant) => [participant.agentID, participant.inboxID]),
    })),
    messages: messages.map((message) => [message.author.kind, message.text]),
  }).toStrictEqual({
    threads: [
      {
        threadID: 'conversation',
        agents: [[await nixie.readDefaultAgentID(), 'conversation']],
      },
    ],
    messages: [
      ['user', 'Sow the peas.'],
      ['user', 'And the beans.'],
      ['agent', 'Both are in.'],
    ],
  });
});

test('it stops the agent of the old conversation while you pause the thread and its inbox, and lets it go on once you resume both', async () => {
  const ctx = setupTest();

  ctx.scripted.push({ text: 'They are in.' });

  await ctx.writeStore(['Sow the peas.']);

  const nixie = await ctx.start();

  await waitFor(async () => {
    const thread = await nixie.readThread();

    expect(thread.messages).toHaveLength(2);
  });

  const holds = [
    { type: 'conversation.thread', id: 'conversation' },
    { type: 'threads.thread', id: 'conversation' },
  ];

  const countAsked = (words: string) =>
    ctx.scripted.requests.filter((request) => JSON.stringify(request.messages).includes(words))
      .length;

  for (const only of holds) {
    await nixie.you.act('kernel.pause', { only });
  }

  ctx.scripted.push({ text: 'It is on.' }, { text: 'It is done.' });

  const before = await nixie.readThread();

  await nixie.you.act('conversation.send', {
    threadID: ctx.threadID,
    message: 'Water the leeks.',
    membershipVersion: before.thread.membershipVersion,
  });

  // The turn of a later thread has come, so the paused one has had its chance.
  await openTestThread(nixie.you, 'Weigh the seed trays.');

  await waitFor(() => {
    expect(countAsked('Weigh the seed trays.')).toBe(1);
  });

  const whilePaused = countAsked('Water the leeks.');

  for (const only of holds) {
    await nixie.you.act('kernel.resume', { only });
  }

  await waitFor(() => {
    expect(countAsked('Water the leeks.')).toBe(1);
  });

  expect(whilePaused).toBe(0);
});
