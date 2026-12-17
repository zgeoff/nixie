import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { buildSkillMark } from './build-skill-mark.ts';

test("it marks a skill's instructions by its item ID and version number", () => {
  expect(buildSkillMark(buildMockListedSkill({ name: 'garden', number: 3 }))).toBe(
    'skills:garden@3',
  );
});
