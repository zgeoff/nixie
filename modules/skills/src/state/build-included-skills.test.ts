import { expect, test } from 'bun:test';
import { startSkillsHost } from '../test-utils/start-skills-host.ts';
import { buildIncludedSkills } from './build-included-skills.ts';

function setupTest() {
  return startSkillsHost({
    lists: { 'task-1': ['beds:sowing'] },
    included: [
      {
        name: 'beds:sowing',
        files: {
          'SKILL.md':
            '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
          'depths.md': 'Peas go 5 cm deep.',
        },
      },
    ],
  });
}

test('it is off until you switch it on, and a task that names it has it before', async () => {
  const ctx = await setupTest();
  const listed = await ctx.listSkills();

  expect({
    isOn: listed.map((skill) => skill.isOn),
    conversation: await ctx.readWords('conversation', 'beds:sowing'),
    task: await ctx.readWords('task-1', 'beds:sowing'),
  }).toStrictEqual({ isOn: [false], conversation: 'not-listed', task: 'Sow thinly.\n' });
});

test('it gives the assistant the instructions and the files of a skill that is on', async () => {
  const ctx = await setupTest();

  await ctx.you().act('skills.switch', { name: 'beds:sowing', isOn: true });

  const caller = ctx.assistantIn('conversation');

  const read = await caller.act('skills.read', { name: 'beds:sowing' });
  const file = await caller.act('skills.read', { name: 'beds:sowing', path: 'depths.md' });

  expect([read, file]).toMatchObject([
    { value: { kind: 'skill', text: 'Sow thinly.\n', files: ['depths.md'] } },
    { value: { kind: 'file', text: 'Peas go 5 cm deep.' } },
  ]);
});

test('it opens by its name, with no ID and no history', async () => {
  const ctx = await setupTest();
  const opened = await ctx.you().act('skills.open', { name: 'beds:sowing' });

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      skillID: null,
      number: null,
      name: 'beds:sowing',
      layer: 'included',
      state: 'in-force',
      contents: [{ path: 'SKILL.md' }, { path: 'depths.md', text: 'Peas go 5 cm deep.' }],
      yours: null,
      history: [],
    },
  });
});

test('it shows the skill before a tool that it covers, once', async () => {
  const ctx = await setupTest();

  await ctx.you().act('skills.switch', { name: 'beds:sowing', isOn: true });

  const gate = ctx.skilling.makeGate((read) => ctx.testHost.host.readPorts(read));
  const call = { threadID: 'conversation', name: 'beds_sow', toolName: 'beds_sow' };

  const signal = new AbortController().signal;

  const first = await gate({ ...call, seenItems: [] }, signal);

  const shownItems = first.kind === 'stop' ? first.shownItems : [];

  const second = await gate({ ...call, seenItems: shownItems }, signal);

  expect({ first, second }).toStrictEqual({
    first: {
      kind: 'stop',
      text: expect.stringContaining('Sow thinly.'),
      sources: [],
      shownItems: [expect.stringMatching(/^skills:beds-sowing-[0-9a-f]{8}@1$/u)],
    },
    second: { kind: 'run' },
  });
});

test('it stays on across a restart once you switch it on', async () => {
  const ctx = await setupTest();

  await ctx.you().act('skills.switch', { name: 'beds:sowing', isOn: true });
  await ctx.restart();

  const listed = await ctx.listSkills();

  expect(listed.map((skill) => skill.isOn)).toStrictEqual([true]);
});

test('it lets nobody write, edit or retire it', async () => {
  const ctx = await setupTest();

  const name = 'beds:sowing';

  await ctx.you().act('skills.switch', { name, isOn: true });

  const [skill] = await ctx.listSkills();

  const version = skill?.version ?? '';

  const tries = [
    await ctx.writeWords('you', name, 'Sow thickly.'),
    await ctx.you().act('skills.edit', { name, version, append: 'More.' }),
    await ctx.assistantIn('conversation').act('skills.edit', { name, version, append: 'More.' }),
    await ctx.you().act('skills.retire', { name }),
  ];

  expect(tries).toMatchObject([
    { kind: 'refused', refusal: { kind: 'refused' } },
    { kind: 'refused', refusal: { kind: 'refused' } },
    { kind: 'refused', refusal: { kind: 'refused' } },
    { kind: 'refused', refusal: { kind: 'refused' } },
  ]);
});

test.each([
  ['a name with no feature in front', 'sowing', 'name: sowing'],
  ['a header with another name', 'beds:sowing', 'name: digging'],
])('#buildIncludedSkills refuses %s', (_what, name, header) => {
  const text = `---\n${header}\ndescription: Sows a bed.\n---\nSow.\n`;

  expect(() => buildIncludedSkills([{ name, files: { 'SKILL.md': text } }])).toThrow();
});
