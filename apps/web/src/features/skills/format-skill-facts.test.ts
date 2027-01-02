import { expect, test } from 'bun:test';
import { formatSkillFacts } from './format-skill-facts.ts';

test.each([
  [{ skillID: 'skill-1', state: 'in-force', number: 4 }, 'Version 4'],
  [{ skillID: null, state: 'in-force', number: null }, 'Comes with nixie · Version 9c1f02ab41d0'],
  [{ skillID: 'skill-1', state: 'retired', number: 2 }, 'Retired · Version 2'],
] as const)('it describes the skill %j as %s', (skill, label) => {
  expect(formatSkillFacts({ ...skill, version: '9c1f02ab41d0e5' })).toBe(label);
});
