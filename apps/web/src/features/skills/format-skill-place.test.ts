import { expect, test } from 'bun:test';
import { formatSkillPlace } from './format-skill-place.ts';

test.each([
  [{ skillID: 'skill-1', state: 'in-force' }, null],
  [{ skillID: null, state: 'in-force' }, 'Comes with nixie'],
  [{ skillID: 'skill-1', state: 'retired' }, 'Retired'],
] as const)('it describes the skill %j as %s', (skill, label) => {
  expect(formatSkillPlace(skill)).toBe(label);
});
