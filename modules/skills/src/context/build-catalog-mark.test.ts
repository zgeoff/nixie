import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { buildCatalogMark } from './build-catalog-mark.ts';

test('it gives one mark that changes when a listed skill changes version', () => {
  const marks = [
    buildCatalogMark([buildMockListedSkill({ name: 'garden', number: 1 })]),
    buildCatalogMark([buildMockListedSkill({ name: 'garden', number: 2 })]),
  ];

  expect({ marks, distinct: new Set(marks).size }).toStrictEqual({
    marks: [
      expect.stringMatching(/^skills-catalog:[0-9a-f]{64}@1$/u),
      expect.stringMatching(/^skills-catalog:[0-9a-f]{64}@1$/u),
    ],
    distinct: 2,
  });
});

test('it gives the same mark whatever order the skills are listed in', () => {
  const garden = buildMockListedSkill({ name: 'garden' });
  const orchard = buildMockListedSkill({ name: 'orchard' });

  expect(buildCatalogMark([garden, orchard])).toBe(buildCatalogMark([orchard, garden]));
});
