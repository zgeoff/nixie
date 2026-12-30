import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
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
    readTexts,
    script: testHost.scripted.push,

    // The fields of a tool, as the model's newest request names them.
    readToolFields: (name: string) => {
      const tool = testHost.scripted.requests.at(-1)?.tools.find((one) => one.name === name);
      const schema = z.looseObject({ properties: z.record(z.string(), z.unknown()) });

      return Object.keys(schema.parse(tool?.inputSchema).properties);
    },

    // What the newest request for the task of this name says.
    readInputOf: (name: string) => {
      const request = testHost.scripted.requests.findLast((one) => one.system.includes(name));

      return JSON.stringify(request?.messages);
    },

    // Picks a reply of the script for the task of this name, or for every other thread.
    isFor: (name: string) => (request: ModelRequest) => request.system.includes(name),
    isNotFor: (name: string) => (request: ModelRequest) => !request.system.includes(name),

    // Each request's messages, one line each.
    readRequests: () =>
      testHost.scripted.requests.map((request) =>
        request.messages.map((message) => JSON.stringify(message)),
      ),
    countRequestsFor: (name: string) =>
      testHost.scripted.requests.filter((request) => request.system.includes(name)).length,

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

    // Puts the conversation on a key whose last day is given.
    useKeyUntil: async (lastDay: string) => {
      const connected = await you.act('models.connect', {
        provider: 'openrouter',
        key: 'the-orchard-key',
        lastDay,
      });

      const chosen = await you.act('models.choose', {
        conversation: { provider: 'openrouter', model: 'anthropic/claude-haiku-5.5' },
      });

      invariant(
        connected.kind === 'done' && chosen.kind === 'done',
        `the connect ended ${connected.kind}, and the choice ${chosen.kind}`,
      );
    },
    pause: (input: Held) => you.act('kernel.pause', input),
    resume: (input: Held) => you.act('kernel.resume', input),
    advanceTo: (at: string) => {
      testHost.advanceClock(Date.parse(at) - testHost.clock.now());
    },
    readNow: async () => {
      const now = await you.act('time.now', {});

      invariant(now.kind === 'done', `the time read ended ${now.kind}`);

      return [now.value.local, now.value.timeZone, now.value.timeZoneFrom];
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

test('it tells the agent of a newer thread what you changed in memory meanwhile', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');

  await ctx.post('The gate code is 4417.', 'Australia/Sydney');

  const said = await ctx.you.act('conversation.read', {});

  invariant(said.kind === 'done', 'the conversation loaded');

  const remembered = await ctx.you.act('memory.remember', {
    text: 'The gate code is 4417',
    gist: 'gate code',
    topic: 'garden',
    subject: 'owner',
    sourceIDs: said.value
      .slice(0, 1)
      .map((message) => ({ type: 'threads.message', id: message.messageID })),
  });

  const opened = await ctx.you.act('conversation.create-thread', { message: 'Plan the orchard.' });

  invariant(remembered.kind === 'done' && opened.kind === 'done', () =>
    JSON.stringify([remembered, opened]),
  );

  const readRequestWith = (words: string) =>
    waitFor(() => {
      const request = ctx.readRequests().find((messages) => messages.join('').includes(words));

      invariant(request !== undefined, `no request says "${words}" yet`);

      return request.join('');
    });

  await readRequestWith('Plan the orchard.');

  await ctx.you.act('memory.edit', {
    itemID: remembered.value.itemID,
    version: 1,
    text: 'The gate code is 9052',
  });

  await ctx.you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(opened.value.threadID),
    membershipVersion: 1,
    message: 'Now the hedge.',
  });

  const request = await readRequestWith('Now the hedge.');

  expect(request).toMatch(/Changed in memory.*The gate code is 9052/su);
});

test('it tells an agent that has shared memory and no recall tool nothing about recall', async () => {
  const ctx = await setupTest('2027-05-08T00:00:00Z');

  await ctx.post('My name is Robin.', 'Australia/Sydney');

  const messages = await ctx.you.act('conversation.read', {});

  invariant(messages.kind === 'done', 'the conversation loaded');

  const remembered = await ctx.you.act('memory.remember', {
    text: 'Name is Robin',
    gist: 'their name',
    topic: 'people',
    subject: 'owner',
    sourceIDs: messages.value
      .slice(0, 1)
      .map((message) => ({ type: 'threads.message', id: message.messageID })),
  });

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
    namesRecall: index.includes('memory_recall'),
  }).toStrictEqual({ hasItem: true, namesRecall: false });
});
