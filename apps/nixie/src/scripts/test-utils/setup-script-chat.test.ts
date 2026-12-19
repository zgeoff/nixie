import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { setupScriptChat } from './setup-script-chat.ts';

function setupTest(options: Parameters<typeof setupScriptChat>[0] = {}) {
  return setupScriptChat(options);
}

test('it takes a short ID from a regular tool, and gives short IDs and times that work in both', async () => {
  const ctx = await setupTest();
  const written = await ctx.useTool('notebook_write', { title: 'Beans', body: 'Dry.' });

  const noteID = /"noteID":"(?<id>[^"]+)"/u.exec(written)?.groups?.['id'] ?? '';

  expect(noteID).toMatch(/^[a-z][0-9a-z]{1,8}$/u);

  const ran = await ctx.useTool('scripts_run', {
    code: `
      const { note } = await nixie.notebook.read({ noteID: '${noteID}' });
      const set = await nixie.reminders.set({ text: note.body, dueAtMs: '2099-01-01T09:00' });
      const [left] = await nixie.reminders.list({});
      const later = new Date(new Date(left.dueAtMs).getTime() + 3_600_000).toISOString();
      await nixie.reminders.reschedule({ reminderID: set.reminderID, dueAtMs: later });
      return { same: note.noteID === '${noteID}', set: set.reminderID, due: left.dueAtMs };
    `,
  });

  expect(ran).toContain('"same":true');
  expect(ran).toContain('"due":"2099-01-01T09:00:00+00:00"');

  const set = /"set":"(?<id>[^"]+)"/u.exec(ran)?.groups?.['id'] ?? '';

  expect(set).toMatch(/^[a-z][0-9a-z]{1,8}$/u);

  const listed = await ctx.useTool('reminders_list', {});

  expect(listed).toContain(`"reminderID":"${set}"`);
  expect(listed).toContain('2099-01-01T10:00:00+00:00');
});

test('it gives the model the skill that covers a script before any of the script runs', async () => {
  const ctx = await setupTest();

  await ctx.writeGardenSkill();

  const code = `
    await nixie.notebook.write({ title: 'Beans', body: 'Dry.' });
    for (const note of await nixie.reminders.list({})) await nixie.reminders.set({ text: note.text, dueAtMs: '2099-01-01T09:00' });
    return 'set';
  `;

  const first = await ctx.useTool('scripts_run', { code });

  expect(first).toContain('None of this script ran.');
  expect(first.match(/Water before nine/gu)).toHaveLength(1);

  const notes = await ctx.nixie().owner.act('notebook.list', {});

  expect(JSON.stringify(notes)).not.toContain('Beans');

  const second = await ctx.useTool('scripts_run', { code });

  expect(second).toContain('"state":"returned"');
});

test('it gives the skill for a covered action behind a condition, before the script does anything', async () => {
  const ctx = await setupTest();

  await ctx.writeGardenSkill();

  const ran = await ctx.useTool('scripts_run', {
    code: `
      await nixie.notebook.write({ title: 'Beans', body: 'Dry.' });
      const set = await nixie.reminders.list({});
      if (set.length === 0) await nixie.reminders.set({ text: 'Water', dueAtMs: '2099-01-01T09:00' });
      return 'done';
    `,
  });

  expect(ran).toContain('None of this script ran.');
  expect(ran).toContain('Water before nine');

  const notes = await ctx.nixie().owner.act('notebook.list', {});

  expect(JSON.stringify(notes)).not.toContain('Beans');
});

test('it turns down a script that hides what it uses, says which line, and runs none of it', async () => {
  const ctx = await setupTest();

  const ran = await ctx.useTool('scripts_run', {
    code: `await nixie.notebook.write({ title: 'Beans', body: 'Dry.' });
const { reminders } = nixie;
return reminders.list({});`,
  });

  expect(ran).toContain('uses nixie on line 2 in a way that hides the action');

  const notes = await ctx.nixie().owner.act('notebook.list', {});

  expect(JSON.stringify(notes)).not.toContain('Beans');
});

test('it says what a script did before it threw', async () => {
  const ctx = await setupTest();

  const ran = await ctx.useTool('scripts_run', {
    code: `
      await Promise.all([1, 2, 3].map((n) => nixie.reminders.set({ text: 'Bed ' + n, dueAtMs: '2099-01-01T09:00' })));
      await nixie.reminders.cancel({ reminderID: 'nope' }).catch(() => null);
      throw new TypeError('no fourth bed');
    `,
  });

  expect(ran).toContain('"state":"threw"');
  expect(ran).toContain('TypeError: no fourth bed');
  expect(ran).toContain('{"operation":"reminders.set","became":"done","times":3}');
  expect(ran).toMatch(/"operation":"reminders\.cancel","became":"(?:invalid|refused)"/u);
});

test('it asks for all that a script sends at once, says what waits, and tells the end once', async () => {
  const ctx = await setupTest();

  const ran = await ctx.useTool('scripts_run', {
    code: `
      const sent = await Promise.allSettled(['robin', 'wren', 'kit'].map((name) =>
        nixie.post.letter({ to: name + '@garden.test', text: 'Hello' })));
      return sent.map((one) => one.status);
    `,
  });

  expect(ran).toContain('"state":"waits"');
  expect(ran).toContain('"became":"waits for the user","times":3');

  await ctx.waitForQuestions(3);
  await ctx.nixie().answer('approve');
  await ctx.nixie().answer('reject');
  await ctx.nixie().answer('approve');

  const last = await ctx.expectLate('"state":"returned"');

  expect(last.match(/fulfilled/gu)).toHaveLength(2);
  expect(last.match(/rejected/gu)?.length).toBeGreaterThanOrEqual(1);
  expect(ctx.asked).toHaveLength(2);
});

test('it says that nobody knows whether a send arrived, and never sends it again', async () => {
  const ctx = await setupTest();

  const ran = await ctx.useTool('scripts_run', {
    code: `
      await nixie.reminders.set({ text: 'Ask wren', dueAtMs: '2099-01-01T09:00' });
      return nixie.post.telegram({ text: 'Frost tonight' });
    `,
  });

  expect(ran).toContain('{"operation":"reminders.set","became":"done","times":1}');
  expect(ran).toContain('{"operation":"post.telegram","became":"waits for the user","times":1}');

  await ctx.waitForQuestions(1);
  await ctx.nixie().answer('approve');

  const late = await ctx.expectLate('The script still waits');

  expect(late).toContain('{"operation":"post.telegram","became":"unknown","times":1}');

  await ctx.restart();

  expect(ctx.asked).toStrictEqual(['/telegrams']);
});

test.each([
  [
    'waits for nothing',
    'await new Promise(() => {})',
    'waits for a promise that nothing will settle',
  ],
  ['never yields', 'while (true) {}', 'computed for longer than 1 second'],
  ['returns too much', "return 'x'.repeat(200_000)", 'more than 100,000 characters'],
  ['is too long', `return 1; // ${'x'.repeat(50_000)}`, 'longer than 50000 characters'],
  ['hoards', "const all = []; for (;;) all.push('x'.repeat(1e6) + all.length)", 'more than 64 MB'],
])('it tells the model which limit it hit when a script %s', async (_name, code, words) => {
  const ctx = await setupTest();
  const ran = await ctx.useTool('scripts_run', { code });

  expect(ran).toContain(words);
});

test('it stops a script that asks for more than a thousand actions, before the last ones', async () => {
  const ctx = await setupTest();

  const ran = await ctx.useTool('scripts_run', {
    code: 'return Promise.all(Array.from({ length: 1200 }, () => nixie.post.box()))',
  });

  expect(ran).toContain('asked for more than 1000 actions');
  expect(ran).toContain('"became":"never began","times":1200');
});

test('it does a whole conversation with the one tool', async () => {
  const ctx = await setupTest({ hasOnlyScripts: true });

  const help = await ctx.useTool('scripts_run', {
    code: "return nixie.scripts.help({ area: 'reminders' })",
  });

  expect(ctx.requests[0]?.tools.map((tool) => tool.name).toSorted()).toStrictEqual(['scripts_run']);

  expect(
    ctx.requests[0]?.tools.find((tool) => tool.name === 'scripts_run')?.description.length,
  ).toBeLessThan(900);

  expect(help).toContain('nixie.reminders.set({ text: string');

  const set = await ctx.useTool('scripts_run', {
    code: "return nixie.reminders.set({ text: 'Water', dueAtMs: '2099-01-01T09:00' })",
  });

  const reminderID = /reminderID":"(?<id>[^"]+)"/u.exec(set)?.groups?.['id'] ?? '';

  const cancelled = await ctx.useTool('scripts_run', {
    code: `return nixie.reminders.cancel({ reminderID: '${reminderID}' })`,
  });

  expect(cancelled).toContain('"state":"returned"');

  const reminders = await ctx.nixie().readReminders();

  expect(JSON.stringify(reminders)).not.toContain('"state":"scheduled"');
});

// What a script that waited across an upgrade does today. Nobody has agreed a rule for it.
test.each([
  ['nothing changed', { choice: 'approve', words: '"state":"returned"', letters: 1 }],
  [
    'the letter has a renamed field',
    { upgrade: 'renamed', choice: 'reject', words: '"state":"threw"', letters: 0 },
  ],
  [
    'the letter has a new field with a default',
    { upgrade: 'stamped', choice: 'approve', words: '"state":"returned"', letters: 1 },
  ],
  [
    'the letter has gone',
    { upgrade: 'gone', choice: 'reject', words: '"state":"threw"', letters: 0 },
  ],
  [
    'the box gives another shape',
    { upgrade: 'reshaped', choice: 'approve', words: '"state":"returned"', letters: 1 },
  ],
] as const)('it ends a script that waited across an upgrade when %s', async (_name, plan) => {
  const ctx = await setupTest();

  await ctx.useTool('scripts_run', {
    code: `
        const box = await nixie.post.box();
        const sent = await nixie.post.letter({ to: 'robin@garden.test', text: 'There are ' + box.letters });
        return { sent, box, again: await nixie.post.box() };
      `,
  });

  const upgrade = 'upgrade' in plan ? plan.upgrade : undefined;

  await ctx.restart(upgrade);
  await ctx.nixie().answerAny(plan.choice);
  await ctx.expectLate(plan.words);

  expect(ctx.asked).toHaveLength(plan.letters);
});

test('it goes on after an upgrade when something it already did takes another input now', async () => {
  const ctx = await setupTest();

  await ctx.useTool('scripts_run', {
    code: `
      const first = await nixie.post.letter({ to: 'robin@garden.test', text: 'One' });
      const second = await nixie.post.telegram({ text: 'Two' }).catch((error) => error.kind);
      return { first, second };
    `,
  });

  await ctx.waitForQuestions(1);
  await ctx.nixie().answer('approve');

  await waitFor(() => {
    expect(ctx.asked).toHaveLength(1);
  });

  await ctx.waitForQuestions(1);
  await ctx.restart('renamed');
  await ctx.nixie().answer('reject');

  const last = await ctx.expectLate('has ended');

  expect(last).toContain('{"first":"sent","second":"rejected"}');
  expect(ctx.asked).toHaveLength(1);
});
