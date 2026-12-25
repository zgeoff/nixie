import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';

function setupTest() {
  return startSkillsHost({ asks: ['skills.edit'], lists: { 'task-1': ['garden'] } });
}

test('it shows a card that says what each change does, with only the new text to edit', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [{ find: 'dawn', replace: 'dusk' }],
    append: 'Weed on Fridays.',
  });

  const card = await ctx.readOpenCard();

  expect(card.description.value).toMatchObject({
    sentence: 'Replace 1 passage in the instructions of the skill garden, and add to its end',
    fields: [
      { label: 'Find', value: 'dawn' },
      {
        label: 'Replace it with',
        value: 'dusk',
        edit: { path: ['changes', 0, 'replace'], kind: 'text' },
      },
      { label: 'Text to add', value: 'Weed on Fridays.', edit: { path: ['append'], kind: 'text' } },
    ],
  });
});

test('it names a file by its plain path on the card, and shows the text it replaces', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    path: './SKILL.md',
    body: '---\nname: garden\ndescription: Beds.\n---\nWater at dusk.\n',
  });

  const card = await ctx.readOpenCard();

  expect(card.description.value).toMatchObject({
    sentence: 'Replace all the text of SKILL.md in the skill garden',
    fields: [
      { label: 'New text' },
      { label: 'Text it replaces', value: expect.stringContaining('Water at dawn.') },
    ],
  });
});

test('it shows the text that a new body replaces, and that your skill stays as you wrote it', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('you', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    body: 'Water at dusk.',
  });

  const card = await ctx.readOpenCard();

  expect(card.description.value).toMatchObject({
    sentence: 'Replace all the text of the instructions of the skill garden',
    fields: [
      { label: 'New text', value: 'Water at dusk.', edit: { path: ['body'], kind: 'text' } },
      { label: 'Text it replaces', value: 'Water at dawn.\n' },
      { label: 'Your skill', value: "It stays as you wrote it, behind the assistant's." },
    ],
  });
});

test('it writes the words you put on the card, and then the assistant cannot retire the skill', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [{ find: 'dawn', replace: 'dusk' }],
  });

  await ctx.approve({ 'changes.0.replace': 'noon' });

  const words = await ctx.readWords('conversation', 'garden');
  const retired = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  expect({ words, retired }).toMatchObject({
    words: 'Water at noon.\n',
    retired: {
      kind: 'refused',
      sentence: "You can't retire this skill, because some of its words aren't yours.",
    },
  });
});

test('it numbers the passage of each box on a card of several', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn. Weed at noon.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [
      { find: 'dawn', replace: 'dusk' },
      { find: 'noon', replace: 'night', all: true },
    ],
  });

  const card = await ctx.readOpenCard();

  expect(card.description.value.fields).toStrictEqual([
    { label: 'Find (passage 1)', value: 'dawn' },
    {
      label: 'Replace it with (passage 1)',
      value: 'dusk',
      edit: { path: ['changes', 0, 'replace'], kind: 'text' },
    },
    { label: 'Find every (passage 2)', value: 'noon' },
    {
      label: 'Replace it with (passage 2)',
      value: 'night',
      edit: { path: ['changes', 1, 'replace'], kind: 'text' },
    },
  ]);
});

test('it says which passage you changed on a card of several', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn. Weed at noon.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [
      { find: 'dawn', replace: 'dusk' },
      { find: 'noon', replace: 'night' },
    ],
  });

  const answered = await ctx.approve({ 'changes.1.replace': 'sunset' });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { result: { edits: [{ label: 'Replace it with (passage 2)', value: 'sunset' }] } },
  });
});

test('it checks the words of the card before it writes them, so a hidden character is refused there', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [{ find: 'dawn', replace: 'dusk' }],
  });

  await ctx.approve({ 'changes.0.replace': `noon${String.fromCodePoint(0x20_2e)}` });

  const words = await ctx.readWords('conversation', 'garden');

  expect(words).toBe('Water at dawn.\n');
});

test('it closes the card and hears that the version is old once you change the skill', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('you', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  const edit = {
    name: 'garden',
    version: written.value.version,
    changes: [{ find: 'dawn', replace: 'dusk' }],
  };

  await ctx.assistantIn('conversation').act('skills.edit', edit);
  await ctx.writeWords('you', 'garden', 'Water at noon.');

  const open = await ctx.you().act('kernel.questions', { state: 'open' });
  const again = await ctx.assistantIn('conversation').act('skills.edit', edit);

  expect({ open, again }).toMatchObject({
    open: { kind: 'done', value: [] },
    again: { kind: 'refused', refusal: { kind: 'stale' } },
  });
});

test.each([
  ['a skill off its list', 'task-1', 'cellar'],
  ['the same name in another case', 'task-1', 'Garden'],
  ['a skill that is off', 'conversation', 'garden'],
])('it refuses an edit of %s before any card shows', async (_case, threadID, name) => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('you', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.writeWords('you', 'cellar', 'Turn the bottles.');
  await ctx.you().act('skills.switch', { name: 'garden', isOn: false });

  const edited = await ctx.assistantIn(threadID).act('skills.edit', {
    name,
    version: written.value.version,
    append: 'Weed.',
  });

  const open = await ctx.you().act('kernel.questions', { state: 'open' });

  expect({ edited, open }).toMatchObject({
    edited: { kind: 'refused', refusal: { kind: 'not-listed', skill: name } },
    open: { kind: 'done', value: [] },
  });
});

test('it refuses more changes than one edit holds, as a wrong input', async () => {
  const ctx = await setupTest();

  const edited = await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: 'v-1',
    changes: Array.from({ length: 51 }, () => ({ find: 'a', replace: 'b' })),
  });

  expect(edited.kind).toBe('invalid');
});

test("it writes your edit of the assistant's skill as a skill of your own, behind the assistant's", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.you().act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [{ find: 'dawn', replace: 'dusk' }],
  });

  const inForce = await ctx.readWords('conversation', 'garden');

  await ctx.you().act('skills.retire', { name: 'garden' });

  const yours = await ctx.readWords('conversation', 'garden');

  expect({ inForce, yours }).toStrictEqual({
    inForce: 'Water at dawn.\n',
    yours: 'Water at dusk.\n',
  });
});

test('it keeps your words on a card yours when you bring the skill back, until the assistant writes it anew', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeWords('conversation', 'garden', 'Water at dawn.');

  invariant(written.kind === 'done', 'the skill was written');

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: written.value.version,
    changes: [{ find: 'dawn', replace: 'dusk' }],
  });

  await ctx.approve({ 'changes.0.replace': 'noon' });
  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.you().act('skills.restore', { name: 'garden' });

  const kept = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  await ctx.you().act('skills.retire', { name: 'garden' });
  await ctx.writeWords('conversation', 'garden', 'Water twice.');

  const anew = await ctx.assistantIn('conversation').act('skills.retire', { name: 'garden' });

  expect({ kept, anew }).toMatchObject({
    kept: { kind: 'refused' },
    anew: { kind: 'done', value: { name: 'garden', retired: true } },
  });
});
