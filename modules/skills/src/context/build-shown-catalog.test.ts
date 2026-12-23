import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { buildShownCatalog } from './build-shown-catalog.ts';

test('it gives one shown item that changes when a listed skill changes version', () => {
  const shownItems = [
    buildShownCatalog([buildMockListedSkill({ name: 'garden', number: 1 })]),
    buildShownCatalog([buildMockListedSkill({ name: 'garden', number: 2 })]),
  ];

  expect({ shownItems, distinct: new Set(shownItems).size }).toStrictEqual({
    shownItems: [
      expect.stringMatching(/^skills-catalog:[0-9a-f]{64}@1$/u),
      expect.stringMatching(/^skills-catalog:[0-9a-f]{64}@1$/u),
    ],
    distinct: 2,
  });
});

test('it gives the same shown item whatever order the skills are listed in', () => {
  const garden = buildMockListedSkill({ name: 'garden' });
  const orchard = buildMockListedSkill({ name: 'orchard' });

  expect(buildShownCatalog([garden, orchard])).toBe(buildShownCatalog([orchard, garden]));
});
