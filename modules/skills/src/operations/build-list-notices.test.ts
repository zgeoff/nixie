import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { buildSkills } from '../test-utils/build-skills.ts';
import { openThread } from '../test-utils/open-thread.ts';
import { readSkill } from '../test-utils/read-skill.ts';
import { writeSkill } from '../test-utils/write-skill.ts';

async function setupTest() {
  const ctx = await startTestDistribution(() => ({ features: [buildSkills().feature] as const }));

  return Object.assign(ctx, { assistantIn: (threadID: string) => openThread(ctx, threadID) });
}

test('it gives each write of the assistant newest first, and none of yours', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');
  await writeSkill(ctx, 'conversation', 'garden', 'Water at dusk.');
  await writeSkill(ctx, 'conversation', 'cellar', 'Turn the bottles.');

  const notices = await ctx.owner.act('skills.notices', {});

  expect(notices).toStrictEqual([
    {
      changeID: expect.any(String),
      actionID: expect.any(String),
      skillID: expect.any(String),
      name: 'cellar',
      atMs: expect.any(Number),
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      number: 1,
      isNew: true,
      hasYours: false,
      isInForce: true,
    },
    {
      changeID: expect.any(String),
      actionID: expect.any(String),
      skillID: expect.any(String),
      name: 'garden',
      atMs: expect.any(Number),
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      number: 1,
      isNew: false,
      hasYours: true,
      isInForce: true,
    },
  ]);
});

test('it gives none for a change that you approved on a card', async () => {
  const ctx = await setupTest();
  const written = await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  ctx.hold('skills.edit');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.kind === 'done' ? written.value.version : '',
    append: 'Weed.',
  });

  const [card] = await ctx.readOpenCards();

  invariant(card?.description, 'the card was drawn');

  await ctx.answerCard(card, { choice: 'approve' });

  const notices = await ctx.owner.act('skills.notices', {});

  expect(notices.map((notice) => [notice.number, notice.isInForce])).toStrictEqual([[1, false]]);
});

test('it gives one for a skill that the assistant writes again under the name it retired, also with the same text', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dusk.');

  const notices = await ctx.owner.act('skills.notices', {});

  expect(notices.map((notice) => [notice.number, notice.isNew, notice.isInForce])).toStrictEqual([
    [2, false, true],
    [1, false, false],
    [1, true, false],
  ]);
});

test('it gives one for a skill that the assistant restores, and none for one that you restore', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.assistantIn('conversation').act('skills.restore', { name: 'garden' });
  await ctx.owner.attempt('skills.retire', { name: 'garden' });
  await ctx.owner.attempt('skills.restore', { name: 'garden' });

  const notices = await ctx.owner.act('skills.notices', {});

  expect(notices.map((notice) => [notice.isNew, notice.isInForce])).toStrictEqual([
    [false, true],
    [true, true],
  ]);
});

test('it says that a version is no longer in force once you retire the skill, across a restart too', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'garden', 'Water at dawn.');
  await writeSkill(ctx, 'conversation', 'garden', 'Water at dusk.');

  await ctx.owner.attempt('skills.retire', { name: 'garden' });
  await ctx.restart();

  const notices = await ctx.owner.act('skills.notices', {});
  const words = await readSkill(ctx, 'conversation', 'garden');

  expect({ inForce: notices.map((notice) => notice.isInForce), words }).toStrictEqual({
    inForce: [false],
    words: 'Water at dawn.\n',
  });
});
