import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { skillsGate } from './skills-gate.ts';

function setupTest() {
  return skillsGate({
    conversationThreadID: 'conversation',
    list: () => [
      buildMockListedSkill({ name: 'garden', coveredTools: ['notebook_write'], number: 2 }),
      buildMockListedSkill({ name: 'orchard', coveredTools: ['notebook_write'], body: 'Prune.' }),
    ],
    renderOutsideText: (text) => `<outside>\n${text}\n</outside>`,
  });
}

test('it stops a covered call, and names the skills it shows as sources and shown items', async () => {
  const gate = setupTest();

  const decision = await gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({
    kind: 'stop',
    text: expect.stringContaining('The skills garden and orchard cover it.'),
    sources: [
      { type: 'skills.skill', id: 'garden' },
      { type: 'skills.skill', id: 'orchard' },
    ],
    shownItems: ['skills:garden@2', 'skills:orchard@1'],
  });
});

test('it shows only the covering skills of which the model holds no version', async () => {
  const gate = setupTest();

  const decision = await gate(
    {
      threadID: 'conversation',
      name: 'nixie.notebook.write',
      toolName: 'notebook_write',
      seenItems: ['skills:garden@1', 'skills-catalog:orchard@1', 'notebook:orchard@1'],
    },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({
    kind: 'stop',
    text: expect.stringContaining('The skill orchard covers it.'),
    sources: [{ type: 'skills.skill', id: 'orchard' }],
    shownItems: ['skills:orchard@1'],
  });
});

test.each([
  ['a tool no skill covers', 'conversation', 'time_now', []],
  [
    'a tool whose skills the model holds',
    'conversation',
    'notebook_write',
    ['skills:garden@2', 'skills:orchard@1'],
  ],
  ["a task's covered call, because a task is given no skills", 'task-7', 'notebook_write', []],
])('it lets %s run', async (_case, threadID, name, seenItems) => {
  const gate = setupTest();

  const decision = await gate(
    { threadID, name, toolName: name, seenItems },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({ kind: 'run' });
});
