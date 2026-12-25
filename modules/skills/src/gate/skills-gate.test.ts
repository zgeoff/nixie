import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { skillsGate } from './skills-gate.ts';

function setupTest() {
  return skillsGate({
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
    { listed: 'all', name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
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
      listed: 'all',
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

test("it lets a covered call run once the model holds yours, though the assistant's version now stands in front", async () => {
  const gate = skillsGate({
    list: () => [
      buildMockListedSkill({ name: 'garden', coveredTools: ['notebook_write'] }),
      buildMockListedSkill({
        name: 'garden',
        item: { type: 'skills.skill', id: 'garden-edited' },
        layer: 'assistant',
        coveredTools: ['notebook_write'],
      }),
    ],
    renderOutsideText: (text) => text,
  });

  const decision = await gate(
    {
      listed: 'all',
      name: 'notebook_write',
      toolName: 'notebook_write',
      seenItems: ['skills:garden@1'],
    },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({ kind: 'run' });
});

test.each([
  ['a tool no skill covers', 'all', 'time_now', []],
  [
    'a tool whose skills the model holds',
    'all',
    'notebook_write',
    ['skills:garden@2', 'skills:orchard@1'],
  ],
  ['a covered call of a thread with no skills', null, 'notebook_write', []],
  [
    'a covered call of a thread whose list names no covering skill',
    ['cellar'],
    'notebook_write',
    [],
  ],
] as const)('it lets %s run', async (_case, listed, name, seenItems) => {
  const gate = setupTest();

  const decision = await gate(
    { listed, name, toolName: name, seenItems },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({ kind: 'run' });
});

test('it stops a covered call for a skill that the thread names, though it is off', async () => {
  const gate = skillsGate({
    list: () => [
      buildMockListedSkill({ name: 'garden', coveredTools: ['notebook_write'], isOn: false }),
    ],
    renderOutsideText: (text) => text,
  });

  const ask = (listed: 'all' | readonly string[]) =>
    gate(
      { listed, name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
      new AbortController().signal,
    );

  const all = await ask('all');
  const named = await ask(['garden']);

  expect([all.kind, named.kind]).toStrictEqual(['run', 'stop']);
});
