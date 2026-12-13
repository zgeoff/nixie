import { expect, test } from 'bun:test';
import { renderListedSkillCatalog } from './render-listed-skill-catalog';

test.each([
  {
    title: 'no line for a list whose every skill loaded',
    list: ['knot-tying'],
    expected: [
      '<skills>',
      'Each skill below is a procedure you can follow. Read one with skill.read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.',
      '- knot-tying: Ties a knot for a load.',
      '</skills>',
    ].join('\n'),
  },
  {
    title: 'each listed skill that did not load once, in name order, after the catalog',
    list: ['tide-tables', 'knot-tying', 'bird-log', 'tide-tables'],
    expected: [
      '<skills>',
      'Each skill below is a procedure you can follow. Read one with skill.read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.',
      '- knot-tying: Ties a knot for a load.',
      '</skills>',
      '',
      '<missing-skills>',
      "Your skill list names these skills, but nixie no longer has them, so you can't read them: bird-log, tide-tables. Say so in your report.",
      '</missing-skills>',
    ].join('\n'),
  },
])('it renders $title', (row) => {
  const catalog = renderListedSkillCatalog(
    row.list,
    [
      {
        name: 'knot-tying',
        frontmatter: {
          name: 'knot-tying',
          description: 'Ties a knot for a load.',
          license: null,
          compatibility: null,
          allowedTools: null,
          coveredTools: [],
          metadata: {},
        },
      },
    ],
    4000,
  );

  expect(catalog).toBe(row.expected);
});

test('it renders the missing line alone when no listed skill loaded', () => {
  expect(renderListedSkillCatalog(['tide-tables'], [], 4000)).toBe(
    [
      '<missing-skills>',
      "Your skill list names these skills, but nixie no longer has them, so you can't read them: tide-tables. Say so in your report.",
      '</missing-skills>',
    ].join('\n'),
  );
});

test('it renders no catalog for an empty list', () => {
  expect(renderListedSkillCatalog([], [], 4000)).toBeNull();
});

test('it keeps the missing line when the cap leaves room for no description', () => {
  const catalog = renderListedSkillCatalog(
    ['knot-tying', 'tide-tables'],
    [
      {
        name: 'knot-tying',
        frontmatter: {
          name: 'knot-tying',
          description: 'Ties a knot for a load.',
          license: null,
          compatibility: null,
          allowedTools: null,
          coveredTools: [],
          metadata: {},
        },
      },
    ],
    1,
  );

  expect(catalog).toInclude(
    "so you can't read them: tide-tables. Say so in your report.\n</missing-skills>",
  );
});
