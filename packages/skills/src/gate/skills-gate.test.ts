import { expect, test } from 'bun:test';
import { skillsGate } from './skills-gate.ts';

test('it stops a covered call and names the skills it shows as the sources', async () => {
  const gate = skillsGate({
    skills: [
      {
        name: 'orchard',
        description: 'Trees.',
        version: 'v-orchard',
        body: 'Prune.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: ['notebook_write'],
      },
      {
        name: 'garden',
        description: 'Beds.',
        version: 'v-garden',
        body: 'Water.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: ['notebook_write'],
      },
    ],
  });

  const decision = await gate({ name: 'notebook_write', seen: [] }, new AbortController().signal);

  expect(decision).toStrictEqual({
    kind: 'stop',
    text: expect.stringContaining('The skills garden and orchard cover it.'),
    sources: [
      { type: 'skill', id: 'garden' },
      { type: 'skill', id: 'orchard' },
    ],
  });
});

test('it shows only the covering skills the model does not hold', async () => {
  const gate = skillsGate({
    skills: [
      {
        name: 'garden',
        description: 'Beds.',
        version: 'v-garden',
        body: 'Water.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: ['notebook_write'],
      },
      {
        name: 'orchard',
        description: 'Trees.',
        version: 'v-orchard',
        body: 'Prune.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: ['notebook_write'],
      },
    ],
  });

  const decision = await gate(
    {
      name: 'notebook_write',
      seen: [
        { type: 'skill', id: 'garden' },
        { type: 'note', id: 'orchard' },
      ],
    },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({
    kind: 'stop',
    text: expect.stringContaining('The skill orchard covers it.'),
    sources: [{ type: 'skill', id: 'orchard' }],
  });
});

test.each([
  ['a tool no skill covers', 'time_now', []],
  ['a tool whose skills the model holds', 'notebook_write', [{ type: 'skill', id: 'garden' }]],
])('it lets %s run', async (_case, name, seen) => {
  const gate = skillsGate({
    skills: [
      {
        name: 'garden',
        description: 'Beds.',
        version: 'v-garden',
        body: 'Water.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: ['notebook_write'],
      },
    ],
  });

  const decision = await gate({ name, seen }, new AbortController().signal);

  expect(decision).toStrictEqual({ kind: 'run' });
});
