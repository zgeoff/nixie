import { expect, test } from 'bun:test';
import { skillsGate } from './skills-gate.ts';

test('it stops a covered call and names the skills it shows as the sources', async () => {
  const gate = skillsGate({
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Beds.',
              version: 'v-garden',
              coveredTools: ['notebook_write'],
              body: 'Water.',
              files: [],
            },
            {
              name: 'orchard',
              description: 'Trees.',
              version: 'v-orchard',
              coveredTools: ['notebook_write'],
              body: 'Prune.',
              files: [],
            },
          ],
        },
      }),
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
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Beds.',
              version: 'v-garden',
              coveredTools: ['notebook_write'],
              body: 'Water.',
              files: [],
            },
            {
              name: 'orchard',
              description: 'Trees.',
              version: 'v-orchard',
              coveredTools: ['notebook_write'],
              body: 'Prune.',
              files: [],
            },
          ],
        },
      }),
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
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Beds.',
              version: 'v-garden',
              coveredTools: ['notebook_write'],
              body: 'Water.',
              files: [],
            },
          ],
        },
      }),
  });

  const decision = await gate({ name, seen }, new AbortController().signal);

  expect(decision).toStrictEqual({ kind: 'run' });
});
