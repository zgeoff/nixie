import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';

function setupTest() {
  return startSkillsHost();
}

test('it puts back the version before an edit, and marks its notice undone', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const [newest] = await ctx.readNotices();

  invariant(newest !== undefined, 'the edit gave a notice');

  const undone = await ctx.you().act('skills.undo', { changeID: newest.changeID });
  const words = await ctx.readWords('conversation', 'garden');
  const notices = await ctx.readNotices();

  expect({ undone, words, undo: notices.map((notice) => notice.undo) }).toMatchObject({
    undone: { kind: 'done', value: { state: 'in-force' } },
    words: 'Water at dawn.\n',
    undo: ['undone', 'changed-since'],
  });
});

test('it retires a new skill, which the assistant then cannot restore', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water.');

  const [notice] = await ctx.readNotices();

  invariant(notice !== undefined, 'the write gave a notice');

  const undone = await ctx.you().act('skills.undo', { changeID: notice.changeID });
  const restored = await ctx.assistantIn('conversation').act('skills.restore', { name: 'garden' });

  expect({ undone, restored }).toMatchObject({
    undone: { kind: 'done', value: { state: 'retired' } },
    restored: {
      kind: 'refused',
      sentence: "You can't restore this skill, because you aren't the one who retired it.",
    },
  });
});

test('it brings back a skill that was retired', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water.');
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  const [skill] = await ctx.listSkills();
  const opened = await ctx.open(skill?.skillID ?? '');

  invariant(opened.kind === 'done', 'the skill opened');

  const [retirement] = opened.value.history;

  const undone = await ctx.you().act('skills.undo', { changeID: retirement?.changeID ?? '' });
  const words = await ctx.readWords('conversation', 'garden');

  expect({ kind: retirement?.kind, undone, words }).toMatchObject({
    kind: 'retire',
    undone: { kind: 'done', value: { state: 'in-force' } },
    words: 'Water.\n',
  });
});

test('it brings back a skill that an undo retired', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water.');

  const [notice] = await ctx.readNotices();

  await ctx.you().act('skills.undo', { changeID: notice?.changeID ?? '' });

  const opened = await ctx.open(notice?.skillID ?? '');

  invariant(opened.kind === 'done', 'the skill opened');

  const [retirement] = opened.value.history;

  const undone = await ctx.you().act('skills.undo', { changeID: retirement?.changeID ?? '' });
  const words = await ctx.readWords('conversation', 'garden');

  expect({ kind: retirement?.kind, undone, words }).toMatchObject({
    kind: 'retire',
    undone: { kind: 'done', value: { state: 'in-force' } },
    words: 'Water.\n',
  });
});

test('it retires a revived skill again, and gives the revival one notice', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const revived = await ctx.readNotices();
  const undone = await ctx.you().act('skills.undo', { changeID: revived[0]?.changeID ?? '' });
  const words = await ctx.readWords('conversation', 'garden');
  const after = await ctx.readNotices();

  expect({ count: revived.length, undone, words, undo: after[0]?.undo }).toMatchObject({
    count: 2,
    undone: { kind: 'done', value: { state: 'retired' } },
    words: 'not-listed',
    undo: 'undone',
  });
});

test("it leaves the assistant's skill the assistant's, so the assistant can still retire it", async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const [newest] = await ctx.readNotices();

  await ctx.you().act('skills.undo', { changeID: newest?.changeID ?? '' });

  const retired = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  expect(retired).toMatchObject({ kind: 'done', value: { kind: 'retired', name: 'garden' } });
});

test('it refuses a change that a later one followed, and one that nobody made', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  const [first] = await ctx.readNotices();

  await ctx.writeWords('conversation', 'garden', 'Water at dusk.');

  const older = await ctx.you().act('skills.undo', { changeID: first?.changeID ?? '' });
  const unknown = await ctx.you().act('skills.undo', { changeID: 'nothing' });

  expect({ older, unknown }).toMatchObject({
    older: { kind: 'refused', refusal: { kind: 'changed-since' } },
    unknown: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});

test('it keeps your words yours when you retire a skill and bring it back', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.writeWords('you', 'garden', 'Water at dusk.');
  await ctx.you().act('skills.retire', { name: 'garden' });

  const [skill] = await ctx.listSkills();
  const opened = await ctx.open(skill?.skillID ?? '');

  invariant(opened.kind === 'done', 'the skill opened');

  await ctx.you().act('skills.undo', { changeID: opened.value.history[0]?.changeID ?? '' });

  const retired = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  expect(retired).toMatchObject({
    kind: 'refused',
    sentence: "You can't retire this skill, because some of its words aren't yours.",
  });
});

test('it keeps your words yours when you undo a skill that the assistant wrote anew, and bring yours back', async () => {
  const ctx = await setupTest();

  await ctx.writeWords('conversation', 'garden', 'Water at dawn.');
  await ctx.writeWords('you', 'garden', 'Water at dusk.');
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.writeWords('conversation', 'garden', 'Water at noon.');

  const [notice] = await ctx.readNotices();

  await ctx.you().act('skills.undo', { changeID: notice?.changeID ?? '' });
  await ctx.you().act('skills.restore', { name: 'garden' });

  const words = await ctx.readWords('conversation', 'garden');
  const retired = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  expect({ words, retired }).toMatchObject({
    words: 'Water at dusk.\n',
    retired: { kind: 'refused' },
  });
});
