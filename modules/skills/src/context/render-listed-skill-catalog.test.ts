import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { renderListedSkillCatalog } from './render-listed-skill-catalog.ts';

test('it gives the line of missing skills alone when no skill of the list is left', () => {
  expect(renderListedSkillCatalog([], ['orchard', 'garden'], 1000)).toBe(
    [
      '<missing-skills>',
      "Your skill list names these skills, but nixie no longer has them, so you can't read them: orchard, garden. Say so in your report.",
      '</missing-skills>',
    ].join('\n'),
  );
});

test('it keeps the line of missing skills when the cap leaves room for no description', () => {
  const catalog = renderListedSkillCatalog(
    [buildMockListedSkill({ name: 'garden', description: 'Plans a vegetable bed.' })],
    ['orchard'],
    0,
  );

  expect(catalog).toEndWith('orchard. Say so in your report.\n</missing-skills>');
});

test('it gives nothing for an empty list', () => {
  expect(renderListedSkillCatalog([], [], 1000)).toBeNull();
});
