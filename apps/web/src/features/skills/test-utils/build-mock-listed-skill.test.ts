import { expect, test } from 'bun:test';
import { buildMockListedSkill } from './build-mock-listed-skill.ts';

test('it builds a skill of yours in force, with the fields it is given', () => {
  expect(buildMockListedSkill({ isOn: false })).toStrictEqual({
    skillID: 'skill-kites',
    name: 'kites',
    layer: 'yours',
    state: 'in-force',
    isOn: false,
    description: 'Picks a kite for the wind.',
    version: '9c1f02ab41d0e5b7',
    number: 1,
    coveredTools: [],
    files: [],
  });
});
