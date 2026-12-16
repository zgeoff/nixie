import { expect, test } from 'bun:test';
import { renderSkillShownText } from './render-skill-shown-text.ts';

test('it shows one covering skill with its version, its files and its instructions', () => {
  const shown = renderSkillShownText('notebook_write', [
    {
      name: 'garden',
      description: 'Plans a vegetable bed.',
      version: 'v-garden',
      body: 'Water at dawn.',
      files: new Map([
        ['SKILL.md', '---'],
        ['rows.md', 'Rows.'],
        ['beds/raised.md', 'Raised.'],
      ]),
      coveredTools: ['notebook_write'],
    },
  ]);

  expect(shown.text).toBe(
    [
      'notebook_write did not run. The skill garden covers it. Follow the instructions below, then call notebook_write again if it still fits.',
      '',
      'skill garden, version v-garden. Read these files with skills_read and a path. beds/raised.md, rows.md',
      'Water at dawn.',
    ].join('\n'),
  );
});

test('it names every covering skill that fits one batch, and leaves the rest for the next call', () => {
  const shown = renderSkillShownText('notebook_write', [
    {
      name: 'garden',
      description: 'Beds.',
      version: 'v-garden',
      body: 'Water.',
      files: new Map([['SKILL.md', '---']]),
      coveredTools: ['notebook_write'],
    },
    {
      name: 'orchard',
      description: 'Trees.',
      version: 'v-orchard',
      body: 'Prune.',
      files: new Map([['SKILL.md', '---']]),
      coveredTools: ['notebook_write'],
    },
    {
      name: 'pond',
      description: 'Water plants.',
      version: 'v-pond',
      body: 'p'.repeat(30_000),
      files: new Map([['SKILL.md', '---']]),
      coveredTools: ['notebook_write'],
    },
  ]);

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
  const shown = renderSkillShownText('notebook_write', [
    {
      name: 'garden',
      description: 'Beds.',
      version: 'v-garden',
      body: 'w'.repeat(64_000),
      files: new Map([['SKILL.md', '---']]),
      coveredTools: ['notebook_write'],
    },
  ]);

  expect(shown).toStrictEqual({
    text: 'notebook_write did not run. The instructions for garden are too long to show here. Read the whole skill with skills_read before retrying.',
    shown: [],
  });
});
