import { expect, test } from 'bun:test';
import { buildMockListedSkill } from './build-mock-listed-skill.ts';

test("it builds an active skill of the user's named by its item, with the fields it is given", () => {
  expect(buildMockListedSkill({ name: 'garden', body: 'Weed.' })).toStrictEqual({
    item: { type: 'skills.skill', id: 'garden' },
    layer: 'yours',
    state: 'active',
    number: 1,
    name: 'garden',
    description: 'Plans a bed.',
    version: 'v-garden',
    coveredTools: [],
    body: 'Weed.',
    files: [],
    isOn: true,
    isUserWorded: false,
    isRetiredByYou: false,
  });
});
