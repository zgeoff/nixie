import { expect, test } from 'bun:test';
import {
  BEAN_SCRIPT,
  INSTALLED_FOLDER,
  LARGE_SCRIPT,
  WAITING_FOLDER,
  readReturned,
  setupScriptFolder,
} from './setup-script-folder.ts';

function setupTest(script: string, from: string | null = null) {
  return setupScriptFolder(script, from);
}

test('it goes on from where it waited, after a kill while it waits and one just after the approval', async () => {
  const ctx = setupTest(BEAN_SCRIPT);

  await ctx.runThenKill(['note', 'run', 'asked', 'told']);

  // The user changes what the script read, then approves, and nixie dies at once.
  await ctx.runUntilDead(['edit', 'approve', 'die']);

  const report = await ctx.run(['ended']);

  expect(readReturned(report.heard)).toContain('"text":"Water the beans"');
  expect(readReturned(report.heard)).toContain('"reply":"sent"');
  expect(readReturned(report.heard)).toContain('"sameReminder":true');

  expect(ctx.readLetters()).toStrictEqual([
    JSON.stringify({ to: 'robin@garden.test', text: 'Water the beans' }),
  ]);

  expect(JSON.stringify(report.reminders).match(/Water the beans/gu)).toHaveLength(1);
});

// Each commit on the way to the question.
test.each([
  'scripts.started',
  'scripts.heard',
  'reminders.set',
  'scripts.waits',
  'scripts.told',
  'kernel.question-raised',
])('it takes the same path once when nixie dies in the commit of %s', async (kind) => {
  const ctx = setupTest(BEAN_SCRIPT);

  await ctx.runUntilDead(['note', 'run', 'asked', 'told', 'hold'], kind);

  // The note changes before the approval, and the replay after it still gives the first answer.
  const report = await ctx.run(['asked', 'edit', 'approve', 'ended']);

  expect({
    letters: ctx.readLetters().length,
    reminders: JSON.stringify(report.reminders).match(/the beans/gu)?.length,
  }).toStrictEqual({ letters: 1, reminders: 1 });
});

// Each commit from the approval to the end.
test.each([
  'kernel.question-answered',
  'kernel.send-queued',
  'kernel.send-attempt-started',
  'kernel.send-outcome',
  'scripts.heard',
  'scripts.ended',
])('it goes on once when nixie dies after the approval in the commit of %s', async (kind) => {
  const ctx = setupTest(BEAN_SCRIPT, WAITING_FOLDER);

  await ctx.runUntilDead(['approve', 'ended', 'hold'], kind);

  // These two are in the commit of the answer, so the answer is lost with it and the question stands.
  const isAnswerLost = ['kernel.question-answered', 'kernel.send-queued'].includes(kind);
  const steps = isAnswerLost ? ['approve', 'ended'] : ['ended'];

  // A letter that nixie can't be sure of goes again after 30 seconds, under the same key.
  const report = await ctx.run(steps, 25);

  expect(readReturned(report.heard)).toContain('"text":"Water the beans"');
  expect(report.heard.filter((text) => text.includes('returned'))).toHaveLength(1);
  expect(ctx.readLetters()).toHaveLength(1);
});

test('it stops where it is when what it read was forgotten, even if the script catches every error', async () => {
  const ctx = setupTest(`
    const read = await nixie.notebook.read({ noteID: 'NOTE' }).catch(() => null);
    const reply = await nixie.post.letter({ to: 'robin@garden.test', text: 'Hello' });
    await nixie.reminders.set({ text: 'After ' + (read === null), dueAtMs: Date.now() + 9_000_000 });
    return reply;
  `);

  await ctx.runThenKill(['note', 'run', 'asked', 'told']);

  const report = await ctx.run(['forget', 'approve', 'ended']);

  expect(report.heard.at(-1)).toContain('has been forgotten or has expired since');
  expect(JSON.stringify(report)).not.toContain('returned');
  expect(JSON.stringify(report.reminders)).not.toContain('After');
});

// A commit of a batch of answers, the one write, and the commit in which the script comes to wait.
test.each([
  ['scripts.heard', 1],
  ['scripts.heard', 5],
  ['reminders.set', 1],
  ['scripts.waits', 1],
] as const)(
  'it ends a large script the same way once when nixie dies in the commit of %s, time %d',
  async (kind, time) => {
    const ctx = setupTest(LARGE_SCRIPT, INSTALLED_FOLDER);

    await ctx.runUntilDead(['run', 'asked', 'told', 'hold'], kind, time);

    const report = await ctx.run(['asked', 'approve', 'ended']);

    expect(readReturned(report.heard)).toContain('"total":87,"reply":"sent"');

    expect(report.heard.at(-1)?.replaceAll('\\', '')).toContain(
      '{"operation":"post.box","became":"done","times":22}',
    );

    expect(ctx.readLetters()).toHaveLength(1);
    expect(JSON.stringify(report.reminders).match(/Counted the beans/gu)).toHaveLength(1);
  },
);
