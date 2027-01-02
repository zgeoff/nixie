import { expect, test } from 'bun:test';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { createConversation } from '../chat/create-conversation.ts';
import { wakeLimitSettings } from './wake-limit-settings.ts';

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
        isUser: (id) => id === 'owner',
        initialAgentID: 'shed-agent',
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
    damageStoredLimit: async () => {
      const kernel = distribution.kernel;

      const events = await kernel.readOpenedLog();

      const changed = events.findLast(
        (event) => event.envelope.kind === 'conversation.wake-limit-changed',
      );

      invariant(changed !== undefined, 'the wake limit was set');

      await seedDamagedPayload(kernel.store, changed.envelope.eventID);
    },
    markLimitIncomplete: () =>
      seedStaleProjections(distribution.kernel.store, {
        owner: 'conversation',
        name: wakeLimitSettings.projection.name,
      }),
  };
}

test('it reads the default in a fresh store', async () => {
  const ctx = await setupTest();
  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: false }, used: 20 });
});

test('it shows damage and uses the default when a stored limit cannot be read', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.set-wake-limit', { times: 12 });
  await ctx.damageStoredLimit();

  const limit = await ctx.read();

  expect(limit).toStrictEqual({ shown: { times: 20, isDamaged: true }, used: 20 });
});

test('it keeps the saved default after restarting with a damaged wake-limit projection', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.set-wake-limit', { times: 12 });
  await ctx.damageStoredLimit();
  await ctx.markLimitIncomplete();
  await ctx.owner.act('conversation.set-wake-limit', { times: 20 });
  await ctx.restart();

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
