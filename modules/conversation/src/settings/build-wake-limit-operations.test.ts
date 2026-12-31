import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { createConversation } from '../chat/create-conversation.ts';
import type { WakeLimitSnapshot } from './types.ts';

async function setupTest() {
  const current: { conversation?: ReturnType<typeof createConversation> } = {};

  const distribution = await startTestDistribution((given) => {
    const conversation = createConversation({
      ownerName: 'Avery',
      readZone: given.readZone,
      readPrompt: () => Promise.resolve({ system: 'Help tend the garden.' }),
      wordForUser: () => Promise.resolve(null),
      readToolUses: () => Promise.reject(new Error('the wake limit does not read tool uses')),
      ordinary: {
        userID: 'owner',
        originalAgentID: 'shed-agent',
        readAgentID: () => Promise.resolve('shed-agent'),
        readAgentName: () => Promise.resolve('Forest'),
        resolveAgent: () => Promise.resolve({ agentID: 'shed-agent' }),
        scrubText: (text) => text,
        giveWithoutRecipients: () => Promise.resolve(null),
        stopMembershipTriggers: () => Promise.resolve([]),
        readMembershipTriggers: () => Promise.resolve([]),
      },
    });

    current.conversation = conversation;

    return { features: [conversation.feature] };
  });

  return {
    ...distribution,
    read: async () => {
      const conversation = current.conversation;

      invariant(conversation !== undefined, 'the conversation is running');

      const shown = await distribution.owner.act('conversation.read-wake-limit', {});
      const used = await distribution.kernel.host.readPorts(conversation.readWakeLimit);

      return { shown, used };
    },
    importLimit: (previous: WakeLimitSnapshot) => {
      const conversation = current.conversation;

      invariant(conversation !== undefined, 'the conversation is running');

      return distribution.kernel.host.writePorts((wired) =>
        conversation.importWakeLimit(wired, previous),
      );
    },
  };
}

test('it reads the default in a fresh store', async () => {
  const ctx = await setupTest();
  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: false }, used: 20 });
});

test('it keeps the previous limit after restart', async () => {
  const ctx = await setupTest();

  await ctx.importLimit({ times: 37, isDamaged: false });
  await ctx.restart();

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 37, isDamaged: false }, used: 37 });
});

test('it keeps a new choice when conversion retries, even when the choice is the default', async () => {
  const ctx = await setupTest();

  await ctx.importLimit({ times: 37, isDamaged: false });
  await ctx.owner.act('conversation.set-wake-limit', { times: 20 });
  await ctx.importLimit({ times: 37, isDamaged: false });

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: false }, used: 20 });
});

test('it shows that the previous limit could not be read until the user sets it again', async () => {
  const ctx = await setupTest();

  await ctx.importLimit({ times: 20, isDamaged: true });

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: true }, used: 20 });
});

test('it repairs the previous limit when the user saves the shown default', async () => {
  const ctx = await setupTest();

  await ctx.importLimit({ times: 20, isDamaged: true });
  await ctx.owner.act('conversation.set-wake-limit', { times: 20 });

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: false }, used: 20 });
});

test('it keeps the effective limit when a rule requires an agent to ask first', async () => {
  const ctx = await setupTest();

  ctx.hold('conversation.set-wake-limit');

  const asked = await ctx.assistant.attempt('conversation.set-wake-limit', { times: 48 });

  expect({ kind: asked.kind, limit: await ctx.read() }).toStrictEqual({
    kind: 'asked',
    limit: { shown: { times: 20, isDamaged: false }, used: 20 },
  });
});

test.each([0, 250_000])('it keeps a limit of %p after restart', async (times) => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.set-wake-limit', { times });
  await ctx.restart();

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times, isDamaged: false }, used: times });
});
