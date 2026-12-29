import { expect, test } from 'bun:test';
import { buildMockOpenedSkill } from './build-mock-opened-skill.ts';

test('it builds the first version of a saved skill, with the fields it is given', () => {
  expect(buildMockOpenedSkill({ state: 'retired' })).toMatchObject({
    name: 'kites',
    state: 'retired',
    contents: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    history: [{ changeID: 'change-1', kind: 'write', version: 1 }],
  });
});
