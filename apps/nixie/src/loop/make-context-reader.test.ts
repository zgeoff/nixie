import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { SubjectRef } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

interface Held {
  readonly only?: SubjectRef;
}

async function setupTest(
  startAt: string,
  replies: readonly ScriptedReply[] = Array.from({ length: 12 }, () => ({ text: 'Noted.' })),
) {
  const testHost = await startAssistantTestHost(replies, {
    startAtMs: Date.parse(startAt),
    isClockStill: true,
    isStoreInMemory: true,
    homeZone: 'Australia/Sydney',
  });

  const you = testHost.nixie.you;

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    invariant(read.kind === 'done', `the read ended ${read.kind}`);

    return read.value.map((message) => (message.state === 'present' ? message.text : null));
  };

  return {
    you,
    host: testHost.nixie.host,
    actors: testHost.nixie.actors,
    readTexts,

    // What the newest request for the task of this name says.
    readInputOf: (name: string) => {
      const request = testHost.scripted.requests.findLast((one) => one.system.includes(name));

      return JSON.stringify(request?.messages);
    },

    // Posts from a device in a zone, and returns once the model has answered.
    post: async (text: string, zone: string) => {
      const before = await readTexts();
      const posted = await you.act('conversation.post', { text, zone });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      await waitFor(async () => {
        const after = await readTexts();

        expect(after).toHaveLength(before.length + 2);
      });
    },
    setReminder: async (text: string, at: string) => {
      const set = await you.act('reminders.set', {
        threadID: 'conversation',
        name: 'Errand',
        note: text,
        when: { at: Date.parse(at) },
      });

      invariant(set.kind === 'done', `the reminder ended ${set.kind}`);
    },
    pause: (input: Held) => you.act('kernel.pause', input),
    advanceTo: (at: string) => {
      testHost.advanceClock(Date.parse(at) - testHost.clock.now());
    },
  };
}

test('it brings a reminder while the conversation alone is paused', async () => {
  const ctx = await setupTest('2027-05-31T15:00:00Z');

  await ctx.setReminder('Call the plumber', '2027-05-31T16:00:00Z');
  await ctx.pause({ only: { type: 'threads.thread', id: 'conversation' } });

  ctx.advanceTo('2027-05-31T16:00:00Z');

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toStrictEqual([
      'Reminder: Call the plumber\nName: Errand\nIt was set for Tue 1 Jun, 02:00, Sydney.',
    ]);
  });
});

test('it tells an agent that has memory and no recall tool nothing about recall', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');

  await ctx.post('My name is Robin.', 'Australia/Sydney');

  const messages = await ctx.you.act('conversation.read', {});

  invariant(messages.kind === 'done', 'the conversation loaded');

  const remembered = await buildAssistantMemory(ctx).act('memory.remember', {
    text: 'Name is Robin',
    gist: 'their name',
    topic: 'people',
    subject: 'owner',
    sourceIDs: messages.value
      .slice(0, 1)
      .map((message) => ({ type: 'threads.message', id: message.messageID })),

    // the other agent reads only what is system
    isSystem: true,
  });

  const kept = await buildAssistantMemory(ctx).act('memory.remember', {
    text: 'Likes green tea',
    gist: 'their tea',
    topic: 'people',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
  });

  invariant(kept.kind === 'done', () => JSON.stringify(kept));

  const agent = await ctx.you.act('agents.create', { name: 'Juniper', tools: [], memory: true });

  invariant(agent.kind === 'done' && remembered.kind === 'done', () =>
    JSON.stringify([agent, remembered]),
  );

  await ctx.you.act('conversation.create-thread', {
    agentID: agent.value.agentID,
    message: 'Good morning.',
  });

  const index = await waitFor(() => {
    const found = /type=\\"memory-index\\".*?<\/system-message/su.exec(
      ctx.readInputOf('Juniper'),
    )?.[0];

    invariant(found !== undefined, 'no request carries the memory index yet');

    return found;
  });

  expect({
    hasItem: index.includes(`[${remembered.value.shortID}] their name`),
    hasAssistantItem: index.includes('their tea'),
    namesRecall: index.includes('memory_recall'),
  }).toStrictEqual({ hasItem: true, hasAssistantItem: false, namesRecall: false });
});
