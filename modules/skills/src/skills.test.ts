import { expect, test } from 'bun:test';
import { skills } from './skills.ts';

test.each([
  [{ name: 'garden' }, { kind: 'valid', input: { name: 'garden' } }],
  [
    { name: 'garden', path: 'beds/raised.md' },
    { kind: 'valid', input: { name: 'garden', path: 'beds/raised.md' } },
  ],
  [
    { name: 'garden', path: '../persona.md' },
    {
      kind: 'invalid',
      issue: "path: write a path inside the skill's folder, such as references/fields.md",
    },
  ],
  [
    { name: 'garden', path: '/etc/hosts' },
    {
      kind: 'invalid',
      issue: "path: write a path inside the skill's folder, such as references/fields.md",
    },
  ],
  [{ name: '' }, { kind: 'invalid', issue: 'name: write the name of a skill on your list' }],
  [
    { name: 'garden', version: 'v1' },
    { kind: 'invalid', issue: 'remove version; skills.read takes name and path' },
  ],
  [[], { kind: 'invalid', issue: 'send an object with the name of a skill' }],
] as const)('it parses %j as the input of skills.read', (input, parsed) => {
  const feature = skills({ skills: [], tools: [] });

  expect(feature.operations?.['skills.read'].parse(input)).toStrictEqual(parsed);
});
