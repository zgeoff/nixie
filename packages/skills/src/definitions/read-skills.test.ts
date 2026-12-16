import { expect, test } from 'bun:test';
import { readSkills } from './read-skills.ts';

function setupTest() {
  return {
    read: (files: Readonly<Record<string, string>>, tools: readonly string[] = []) =>
      readSkills(
        {
          listSkillFiles: () =>
            Promise.resolve(Object.keys(files).filter((path) => path.startsWith('skills/'))),
          read: (path) => {
            const text = Object.hasOwn(files, path) ? files[path] : undefined;
            const bytes = text === undefined ? undefined : new TextEncoder().encode(text);

            return Promise.resolve(bytes);
          },
        },
        { tools },
      ),
  };
}

test('it reads a skill folder into its name, description, version, instructions and files', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    'skills/garden/SKILL.md':
      '---\nname: garden\ndescription: Plans a vegetable bed.\n---\nWater at dawn.\n',
    'skills/garden/rows.md': 'Rows run north.\n',
  });

  expect(read).toStrictEqual({
    kind: 'parsed',
    skills: [
      {
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: '42a64cc740c1a91be9c49d629f926ad9a721519fe479f3cc54dcffad352d442d',
        body: 'Water at dawn.\n',
        files: new Map([
          [
            'SKILL.md',
            '---\nname: garden\ndescription: Plans a vegetable bed.\n---\nWater at dawn.\n',
          ],
          ['rows.md', 'Rows run north.\n'],
        ]),
        coveredTools: [],
      },
    ],
    warnings: [],
  });
});

test('it gives a folder checked out with CRLF line ends the version of the LF commit, and skips dot files', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    'skills/garden/SKILL.md':
      '---\r\nname: garden\r\ndescription: Plans a vegetable bed.\r\n---\r\nWater at dawn.\r\n',
    'skills/garden/rows.md': 'Rows run north.\r\n',
    'skills/garden/.notes.md': 'Kept out.\n',
  });

  expect(read).toStrictEqual({
    kind: 'parsed',
    skills: [
      expect.objectContaining({
        version: '42a64cc740c1a91be9c49d629f926ad9a721519fe479f3cc54dcffad352d442d',
        files: new Map([
          [
            'SKILL.md',
            '---\nname: garden\ndescription: Plans a vegetable bed.\n---\nWater at dawn.\n',
          ],
          ['rows.md', 'Rows run north.\n'],
        ]),
      }),
    ],
    warnings: [],
  });
});

test.each([
  [
    'a name that differs from its folder',
    { 'skills/garden/SKILL.md': '---\nname: orchard\ndescription: Trees.\n---\nPrune.\n' },
    [
      {
        path: 'skills/garden/SKILL.md',
        reason: 'the name orchard differs from its folder name garden',
      },
    ],
  ],
  [
    'a SKILL.md with no frontmatter',
    { 'skills/garden/SKILL.md': 'Water at dawn.\n' },
    [
      {
        path: 'skills/garden/SKILL.md',
        reason: 'the file does not open with YAML frontmatter between --- lines',
      },
    ],
  ],
  [
    'a folder with no SKILL.md',
    { 'skills/garden/rows.md': 'Rows run north.\n' },
    [{ path: 'skills/garden/SKILL.md', reason: 'the skill has no SKILL.md' }],
  ],
  [
    'an empty description',
    { 'skills/garden/SKILL.md': "---\nname: garden\ndescription: ' '\n---\nWater.\n" },
    [{ path: 'skills/garden/SKILL.md', reason: 'description: the description is empty' }],
  ],
  [
    'a hidden character',
    {
      'skills/garden/SKILL.md': `---\nname: garden\ndescription: Beds.\n---\nWater ${String.fromCodePoint(0x20_2e)}at dawn.\n`,
    },
    [
      {
        path: 'skills/garden/SKILL.md',
        reason: 'line 5 holds U+202E, a hidden or bidirectional control character',
      },
    ],
  ],
  [
    'a file directly under skills/',
    { 'skills/notes.md': 'Loose.\n' },
    [{ path: 'skills/notes.md', reason: "a file under skills/ belongs in a skill's folder" }],
  ],
  [
    'a covering skill whose body is past 24,000 characters',
    {
      'skills/garden/SKILL.md': `---\nname: garden\ndescription: Beds.\ncovered-tools: [notebook.write]\n---\n${'w'.repeat(24_001)}`,
    },
    [
      {
        path: 'skills/garden/SKILL.md',
        reason:
          'covered-tools: a skill that covers tools keeps its body within 24,000 characters, and this body holds 24,001',
      },
    ],
  ],
  [
    'a skill the manifest lists that the folder lacks',
    { 'nixie.yaml': 'format: 7\nskills: [orchard]\n' },
    [{ path: 'nixie.yaml', reason: 'skills: no skill is named orchard' }],
  ],
  [
    'a lock entry with no folder',
    {
      'skills/skills.lock.json': JSON.stringify({
        orchard: {
          source: 'https://example.com/skills',
          path: 'orchard',
          commit: 'a'.repeat(40),
          contentHash: 'b'.repeat(64),
        },
      }),
    },
    [{ path: 'skills/skills.lock.json', reason: 'orchard: no skill folder matches the entry' }],
  ],
])('it refuses %s', async (_case, files, problems) => {
  const ctx = setupTest();

  const read = await ctx.read(files);

  expect(read).toStrictEqual({ kind: 'refused', problems });
});

test('it refuses a vendored skill whose files differ from its lock entry', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    'skills/garden/SKILL.md':
      '---\nname: garden\ndescription: Plans a vegetable bed.\n---\nWater at dawn.\n',
    'skills/skills.lock.json': JSON.stringify({
      garden: {
        source: 'https://example.com/skills',
        path: 'garden',
        commit: 'a'.repeat(40),
        contentHash: 'b'.repeat(64),
      },
    }),
  });

  expect(read).toStrictEqual({
    kind: 'refused',
    problems: [
      {
        path: 'skills/garden/',
        reason: expect.stringMatching(
          /^the files differ from the lock entry: the folder hashes to [0-9a-f]{64}, and the entry holds b{64}$/u,
        ),
      },
    ],
  });
});

test('it gives only the skills the manifest lists, and warns on a skill that came with a v1 feature', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    'nixie.yaml': 'format: 7\nskills: [garden, devices:widgets]\n',
    'skills/garden/SKILL.md':
      '---\nname: garden\ndescription: Plans a vegetable bed.\n---\nWater at dawn.\n',
    'skills/orchard/SKILL.md': '---\nname: orchard\ndescription: Trees.\n---\nPrune.\n',
  });

  expect(read).toStrictEqual({
    kind: 'parsed',
    skills: [expect.objectContaining({ name: 'garden' })],
    warnings: [
      {
        path: 'nixie.yaml',
        reason:
          'skills: devices:widgets came with a v1 feature, and this release has no such skill',
      },
    ],
  });
});

test('it names each covered tool as this deployment offers it, from a v1 name or its model name, and warns on the rest', async () => {
  const ctx = setupTest();

  const read = await ctx.read(
    {
      'skills/garden/SKILL.md':
        '---\nname: garden\ndescription: Beds.\ncovered-tools: [notebook.write, mcp__nixie__reminder_set, time_now, widget.write, memory.pin]\n---\nWater.\n',
    },
    ['notebook_write', 'reminders_set', 'time_now'],
  );

  expect(read).toStrictEqual({
    kind: 'parsed',
    skills: [
      expect.objectContaining({ coveredTools: ['notebook_write', 'reminders_set', 'time_now'] }),
    ],
    warnings: [
      {
        path: 'skills/garden/SKILL.md',
        reason:
          'covered-tools: no tool is named widget.write, so the skill shows before no call of it',
      },
      {
        path: 'skills/garden/SKILL.md',
        reason:
          "covered-tools: memory.pin is memory_pin in this release, which this deployment doesn't offer, so the skill shows before no call of it",
      },
    ],
  });
});
