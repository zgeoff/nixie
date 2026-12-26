import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { renderSkillShownText } from './render-skill-shown-text.ts';

test('it shows one covering skill, fenced as outside text, with its version, its files and its instructions', () => {
  const shown = renderSkillShownText(
    'notebook_write',
    [
      buildMockListedSkill({
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: 'v-garden',
        body: 'Water at dawn.',
        files: ['beds/raised.md', 'rows.md'],
        coveredTools: ['notebook_write'],
      }),
    ],
    (text) => `<outside>\n${text}\n</outside>`,
  );

  expect(shown.text).toBe(
    [
      'notebook_write did not run. The skill garden covers it. Follow the instructions below, then call notebook_write again if it still fits.',
      '',
      '<outside>',
      'skill garden, version v-garden. Read these files with skills_read and a path. beds/raised.md, rows.md',
      'Water at dawn.',
      '</outside>',
    ].join('\n'),
  );
});

test('it names every covering skill that fits one batch, and leaves the rest for the next call', () => {
  const shown = renderSkillShownText(
    'notebook_write',
    [
      buildMockListedSkill({
        name: 'garden',
        description: 'Beds.',
        version: 'v-garden',
        body: 'Water.',
        files: [],
        coveredTools: ['notebook_write'],
      }),
      buildMockListedSkill({
        name: 'orchard',
        description: 'Trees.',
        version: 'v-orchard',
        body: 'Prune.',
        files: [],
        coveredTools: ['notebook_write'],
      }),
      buildMockListedSkill({
        name: 'pond',
        description: 'Water plants.',
        version: 'v-pond',
        body: 'p'.repeat(30_000),
        files: [],
        coveredTools: ['notebook_write'],
      }),
    ],
    (text) => `<outside>\n${text}\n</outside>`,
  );

  expect({
    names: shown.shown.map((skill) => skill.name),
    sentence: shown.text.split('\n')[0],
  }).toStrictEqual({
    names: ['garden', 'orchard'],
    sentence:
      'notebook_write did not run. The skills garden and orchard cover it. Follow the instructions below, then call notebook_write again if it still fits.',
  });
});

test('it asks for skills_read when the first covering skill alone is too long to show', () => {
  const shown = renderSkillShownText(
    'notebook_write',
    [
      buildMockListedSkill({
        name: 'garden',
        description: 'Beds.',
        version: 'v-garden',
        body: 'w'.repeat(64_000),
        files: [],
        coveredTools: ['notebook_write'],
      }),
    ],
    (text) => `<outside>\n${text}\n</outside>`,
  );

  expect(shown).toStrictEqual({
    text: 'notebook_write did not run. The instructions for garden are too long to show here. Read the whole skill with skills_read before you call it again.',
    shown: [],
  });
});
