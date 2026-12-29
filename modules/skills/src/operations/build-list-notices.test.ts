import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { buildSkills } from '../test-utils/build-skills.ts';
import { listSkills } from '../test-utils/list-skills.ts';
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
      isInForce: true,
    },
    {
      changeID: expect.any(String),
      actionID: expect.any(String),
      skillID: expect.any(String),
      name: 'garden',
      atMs: expect.any(Number),
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      number: 2,
      isNew: false,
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

test('it offers Undo on neither older notice after you restore the skill', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.assistantIn('conversation').act('skills.restore', { name: 'garden' });
  await ctx.owner.attempt('skills.retire', { name: 'garden' });
  await ctx.owner.attempt('skills.restore', { name: 'garden' });

  const notices = await ctx.owner.act('skills.notices', {});

  expect(notices.map((notice) => [notice.isNew, notice.isInForce])).toStrictEqual([
    [false, false],
    [true, false],
  ]);
});

test('it leaves a later edit in force when Undo of a new skill reaches retirement', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  const [notice] = await ctx.owner.act('skills.notices', {});

  invariant(notice !== undefined, 'the write yielded an Undo notice');

  await writeSkill(ctx, 'you', 'garden', 'Water at dusk.');

  const undo = await ctx.owner.attempt('skills.retire', {
    name: 'garden',
    changeID: notice.changeID,
  });

  const [current] = await listSkills(ctx);
  const words = await readSkill(ctx, 'conversation', 'garden');

  expect({
    result: undo.kind,
    sentence: undo.kind === 'refused' ? undo.sentence : null,
    skill: [current?.state, current?.number, words],
  }).toStrictEqual({
    result: 'refused',
    sentence: 'The skill has changed since then. Nothing was undone.',
    skill: ['in-force', 2, 'Water at dusk.\n'],
  });
});

test('it tells you the skill changed when you press Undo on a forgotten skill', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'conversation', 'garden', 'Water at dawn.');

  const [notice] = await ctx.owner.act('skills.notices', {});

  invariant(notice !== undefined, 'the write yielded an Undo notice');

  await ctx.kernel.capability().act('kernel.forget', {
    subject: { type: 'skills.skill', id: notice.skillID },
  });

  const undo = await ctx.owner.attempt('skills.retire', {
    name: notice.name,
    changeID: notice.changeID,
  });

  const skills = await listSkills(ctx);

  expect({
    result: undo.kind,
    sentence: undo.kind === 'refused' ? undo.sentence : null,
    skills,
  }).toStrictEqual({
    result: 'refused',
    sentence: 'The skill has changed since then. Nothing was undone.',
    skills: [],
  });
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
    words: 'not-listed',
  });
});
