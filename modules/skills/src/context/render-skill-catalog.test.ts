import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { renderSkillCatalog } from './render-skill-catalog.ts';

test('it lists every skill with its description, in name order, within the cap', () => {
  const catalog = renderSkillCatalog(
    [
      buildMockListedSkill({
        name: 'orchard',
        description: 'Prunes fruit trees.',
        version: 'v-orchard',
        body: 'Prune.',
        files: [],
        coveredTools: [],
      }),
      buildMockListedSkill({
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: 'v-garden',
        body: 'Water.',
        files: [],
        coveredTools: [],
      }),
    ],
    1000,
  );

  expect(catalog).toBe(
    [
      '<skills>',
      'Each skill below is a procedure you can follow. Read one with skills_read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.',
      '- garden: Plans a vegetable bed.',
      '- orchard: Prunes fruit trees.',
      '</skills>',
    ].join('\n'),
  );
});

test('it keeps the descriptions that fit the cap and names the other skills', () => {
  const catalog = renderSkillCatalog(
    [
      buildMockListedSkill({
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: 'v-garden',
        body: 'Water.',
        files: [],
        coveredTools: [],
      }),
      buildMockListedSkill({
        name: 'orchard',
        description: 'Prunes fruit trees in late winter, '.repeat(6),
        version: 'v-orchard',
        body: 'Prune.',
        files: [],
        coveredTools: [],
      }),
    ],
    90,
  );

  expect(catalog).toBe(
    [
      '<skills>',
      'Each skill below is a procedure you can follow. Read one with skills_read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.',
      '- garden: Plans a vegetable bed.',
      '- More skills, without descriptions: orchard',
      '</skills>',
    ].join('\n'),
  );
});

test('it gives no catalog for no skills', () => {
  expect(renderSkillCatalog([], 1000)).toBeNull();
});
