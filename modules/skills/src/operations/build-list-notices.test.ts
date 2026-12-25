import { expect, test } from 'bun:test';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';

function setupTest() {
  return startSkillsHost({ asks: ['skills.edit'] });
}

test('it gives each write of the assistant newest first, and none of yours', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water at dawn.');
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');
  await ctx.writeWords('conversation', 'cellar', 'Turn the bottles.');

  const notices = await ctx.readNotices();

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
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.kind === 'done' ? written.value.version : '',
    append: 'Weed.',
  });

  await ctx.approve();

  const notices = await ctx.readNotices();

  expect(notices.map((notice) => [notice.number, notice.isInForce])).toStrictEqual([[1, false]]);
});

test('it gives one for a skill that the assistant writes again under the name it retired, also with the same text', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const notices = await ctx.readNotices();

  expect(notices.map((notice) => [notice.number, notice.isNew, notice.isInForce])).toStrictEqual([
    [2, false, true],
    [1, false, false],
    [1, true, false],
  ]);
});

test('it gives one for a skill that the assistant restores, and none for one that you restore', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.assistantIn('conversation').act('skills.restore', { name: 'garden' });
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.you().act('skills.restore', { name: 'garden' });

  const notices = await ctx.readNotices();

  expect(notices.map((notice) => [notice.isNew, notice.isInForce])).toStrictEqual([
    [false, true],
    [true, true],
  ]);
});

test('it says that a version is no longer in force once you retire the skill, across a restart too', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('you', 'garden', 'Water at dawn.');
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.restart();

  const notices = await ctx.readNotices();
  const words = await ctx.readWords('conversation', 'garden');

  expect({ inForce: notices.map((notice) => notice.isInForce), words }).toStrictEqual({
    inForce: [false],
    words: 'Water at dawn.\n',
  });
});
