import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { agents } from '../agents.ts';

function setupTest() {
  return startTestDistribution((given) => {
    const inherited = ['Never open the shed.', 'Ask before posting.'];

    const registry = agents({
      isOwner: (actor) => actor.id === given.owner.id,
      ownerName: 'Kit',
      originalActor: given.assistant,
      installedActors: [given.owner, given.assistant],
      listPermitted: () => [{ operation: 'agents.list', toolName: 'agents_list' }],
      keptOperations: ['notes.recall'],
      keptAccess: 'It reads the weather.',
      memoryOperations: ['notes.recall'],

      // Only the first assistant's rules are asked for.
      readInheritedRules: (_wired, actor) =>
        Promise.resolve(inherited.filter(() => actor.id === 'assistant')),
    });

    return { features: [registry.feature] as const };
  });
}

test('it shows shared memory as read in each turn, which needs no tool', async () => {
  const ctx = await setupTest();

  ctx.hold('agents.create');

  await ctx.assistant.attempt('agents.create', { name: 'Slate', memory: true });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the request raised a card');

  expect(card.description).toStrictEqual({
    sentence: 'Create an agent named Slate',
    fields: [
      { label: 'Shared memory', value: 'On, and read as each of its turns begins' },
      { label: 'Tools', value: 'None' },
      { label: 'With no tool', value: 'It reads the weather.' },
      { label: 'Also bound by', value: 'Never open the shed.' },
      { label: 'Also bound by', value: 'Ask before posting.' },
    ],
    approveLabel: 'Create',
  });
});

test('it shows what the agent does with no tool, and the rules that hold it back', async () => {
  const ctx = await setupTest();

  ctx.hold('agents.create');

  await ctx.assistant.attempt('agents.create', { name: 'Slate', tools: ['agents_list'] });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the request raised a card');

  expect(card.description).toStrictEqual({
    sentence: 'Create an agent named Slate',
    fields: [
      { label: 'Shared memory', value: 'Off' },
      { label: 'May use', value: 'agents_list' },
      { label: 'With no tool', value: 'It reads the weather.' },
      { label: 'Also bound by', value: 'Never open the shed.' },
      { label: 'Also bound by', value: 'Ask before posting.' },
    ],
    approveLabel: 'Create',
  });
});

test('it creates the agent when you approve the card that shows those rules', async () => {
  const ctx = await setupTest();

  ctx.hold('agents.create');

  await ctx.assistant.attempt('agents.create', { name: 'Slate' });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the request raised a card');

  await ctx.answerCard(card, { choice: 'approve' });

  const listed = await ctx.owner.act('agents.list', {});

  expect(listed).toStrictEqual({
    agents: [{ agentID: expect.any(String), name: 'Slate', state: 'active', isOriginal: false }],
  });
});
