import { expect, test } from 'bun:test';
import { skillsContext } from './skills-context.ts';

test('it gives the catalog as a block whose source names its text', async () => {
  const read = skillsContext({
    skills: [
      {
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: 'v-garden',
        body: 'Water.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: [],
      },
    ],
    capTokens: 1000,
  });

  const blocks = await read({ threadID: 'conversation', given: [] }, new AbortController().signal);

  expect(blocks).toStrictEqual([
    {
      title: 'Skills',
      text: expect.stringContaining('- garden: Plans a vegetable bed.'),
      sources: [{ type: 'skill-catalog', id: expect.stringMatching(/^[0-9a-f]{64}$/u) }],
    },
  ]);
});

test('it gives nothing while the model still holds the same catalog', async () => {
  const read = skillsContext({
    skills: [
      {
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: 'v-garden',
        body: 'Water.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: [],
      },
    ],
    capTokens: 1000,
  });

  const first = await read({ threadID: 'conversation', given: [] }, new AbortController().signal);

  const again = await read(
    { threadID: 'conversation', given: first.flatMap((block) => block.sources) },
    new AbortController().signal,
  );

  expect(again).toStrictEqual([]);
});

test('it gives the catalog again when the model holds an older one', async () => {
  const read = skillsContext({
    skills: [
      {
        name: 'garden',
        description: 'Plans a vegetable bed.',
        version: 'v-garden',
        body: 'Water.',
        files: new Map([['SKILL.md', '---']]),
        coveredTools: [],
      },
    ],
    capTokens: 1000,
  });

  const blocks = await read(
    { threadID: 'conversation', given: [{ type: 'skill-catalog', id: 'older' }] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.title)).toStrictEqual(['Skills']);
});
