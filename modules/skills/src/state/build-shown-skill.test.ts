import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { buildShownSkill } from './build-shown-skill.ts';

test("it names a skill's instructions by its item ID and version number", () => {
  expect(buildShownSkill(buildMockListedSkill({ name: 'garden', number: 3 }))).toBe(
    'skills:garden@3',
  );
});
