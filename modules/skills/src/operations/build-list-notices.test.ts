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
      undo: 'available',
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
      undo: 'available',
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

  expect(notices.map((notice) => [notice.number, notice.undo])).toStrictEqual([
    [1, 'changed-since'],
  ]);
});
