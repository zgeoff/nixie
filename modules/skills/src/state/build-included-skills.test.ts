import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { buildSkills } from '../test-utils/build-skills.ts';
import { listSkills } from '../test-utils/list-skills.ts';
import { openThread } from '../test-utils/open-thread.ts';
import { readSkill } from '../test-utils/read-skill.ts';
import { writeSkill } from '../test-utils/write-skill.ts';
import type { SkillToInclude } from '../types.ts';
import { buildIncludedSkills } from './build-included-skills.ts';

async function setupTest(included: readonly SkillToInclude[]) {
  const lists = new Map<string, readonly string[]>();

  const current: { value: ReturnType<typeof buildSkills> | null } = { value: null };

  const ctx = await startTestDistribution(() => {
    const skilling = buildSkills({ lists, included });

    current.value = skilling;

    return { features: [skilling.feature] as const };
  });

  return Object.assign(ctx, {
    assistantIn: (threadID: string) => openThread(ctx, threadID),
    lists,
    readSkills: () => {
      invariant(current.value, 'skills started');

      return current.value;
    },
  });
}

test('it starts on and a thread that names it can still use it after switching it off', async () => {
  const ctx = await setupTest([
    {
      name: 'beds:sowing',
      files: {
        'SKILL.md':
          '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
        'depths.md': 'Peas go 5 cm deep.',
      },
    },
  ]);

  ctx.lists.set('thread-1', ['beds:sowing']);

  const listed = await listSkills(ctx);
  const before = await readSkill(ctx, 'conversation', 'beds:sowing');

  await ctx.owner.attempt('skills.switch', { name: 'beds:sowing', isOn: false });

  expect({
    isOn: listed.map((skill) => skill.isOn),
    before,
    conversation: await readSkill(ctx, 'conversation', 'beds:sowing'),
    helper: await readSkill(ctx, 'thread-1', 'beds:sowing'),
  }).toStrictEqual({
    isOn: [true],
    before: 'Sow thinly.\n',
    conversation: 'not-listed',
    helper: 'Sow thinly.\n',
  });
});

test('it gives the assistant the instructions and the files of a skill that is on', async () => {
  const ctx = await setupTest([
    {
      name: 'beds:sowing',
      files: {
        'SKILL.md':
          '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
        'depths.md': 'Peas go 5 cm deep.',
      },
    },
  ]);

  await ctx.owner.attempt('skills.switch', { name: 'beds:sowing', isOn: true });

  const caller = ctx.assistantIn('conversation');

  const read = await caller.act('skills.read', { name: 'beds:sowing' });
  const file = await caller.act('skills.read', { name: 'beds:sowing', path: 'depths.md' });

  expect([read, file]).toMatchObject([
    { value: { kind: 'skill', text: 'Sow thinly.\n', files: ['depths.md'] } },
    { value: { kind: 'file', text: 'Peas go 5 cm deep.' } },
  ]);
});

test('it opens by its name, with no ID and no history', async () => {
  const ctx = await setupTest([
    {
      name: 'beds:sowing',
      files: {
        'SKILL.md':
          '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
        'depths.md': 'Peas go 5 cm deep.',
      },
    },
  ]);

  const opened = await ctx.owner.attempt('skills.open', { name: 'beds:sowing' });

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      skillID: null,
      number: null,
      name: 'beds:sowing',
      state: 'in-force',
      contents: [{ path: 'SKILL.md' }, { path: 'depths.md', text: 'Peas go 5 cm deep.' }],
      history: [],
    },
  });
});

test('it shows the skill before a tool that it covers, once', async () => {
  const ctx = await setupTest([
    {
      name: 'beds:sowing',
      files: {
        'SKILL.md':
          '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
        'depths.md': 'Peas go 5 cm deep.',
      },
    },
  ]);

  const gate = ctx.readSkills().makeGate((read) => ctx.kernel.host.readPorts(read));
  const call = { threadID: 'conversation', name: 'beds_sow', toolName: 'beds_sow' };

  const signal = new AbortController().signal;

  const first = await gate({ ...call, seenItems: [] }, signal);

  const shownItems = first.kind === 'stop' ? first.shownItems : [];

  const second = await gate({ ...call, seenItems: shownItems }, signal);

  expect({ first, second }).toStrictEqual({
    first: {
      kind: 'stop',
      text: expect.stringContaining('Sow thinly.'),
      shownItems: [expect.stringMatching(/^skills:beds-sowing-[0-9a-f]{8}@1$/u)],
    },
    second: { kind: 'run' },
  });
});

test('it stays off across a restart once you switch it off', async () => {
  const ctx = await setupTest([
    {
      name: 'beds:sowing',
      files: {
        'SKILL.md':
          '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
        'depths.md': 'Peas go 5 cm deep.',
      },
    },
  ]);

  await ctx.owner.attempt('skills.switch', { name: 'beds:sowing', isOn: false });
  await ctx.restart();

  const listed = await listSkills(ctx);

  expect(listed.map((skill) => skill.isOn)).toStrictEqual([false]);
});

test('it lets nobody write, edit or retire it', async () => {
  const ctx = await setupTest([
    {
      name: 'beds:sowing',
      files: {
        'SKILL.md':
          '---\nname: sowing\ndescription: Sows a bed.\ncovered-tools:\n  - beds_sow\n---\nSow thinly.\n',
        'depths.md': 'Peas go 5 cm deep.',
      },
    },
  ]);

  const name = 'beds:sowing';

  await ctx.owner.attempt('skills.switch', { name, isOn: true });

  const [skill] = await listSkills(ctx);

  const version = skill?.version ?? '';

  const tries = [
    await writeSkill(ctx, 'you', name, 'Sow thickly.'),
    await ctx.owner.attempt('skills.edit', { name, version, append: 'More.' }),
    await ctx.assistantIn('conversation').act('skills.edit', { name, version, append: 'More.' }),
    await ctx.owner.attempt('skills.retire', { name }),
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
