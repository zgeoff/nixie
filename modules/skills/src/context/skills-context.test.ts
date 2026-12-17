import { expect, test } from 'bun:test';
import { skillsContext } from './skills-context.ts';

test('it gives the conversation the catalog as a block whose source names its text', async () => {
  const read = skillsContext({
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Plans a vegetable bed.',
              version: 'v-garden',
              coveredTools: [],
              body: 'Water.',
              files: [],
            },
          ],
        },
      }),
    conversationThreadID: 'conversation',
    contextWindow: 50_000,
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
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Plans a vegetable bed.',
              version: 'v-garden',
              coveredTools: [],
              body: 'Water.',
              files: [],
            },
          ],
        },
      }),
    conversationThreadID: 'conversation',
    contextWindow: 50_000,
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
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Plans a vegetable bed.',
              version: 'v-garden',
              coveredTools: [],
              body: 'Water.',
              files: [],
            },
          ],
        },
      }),
    conversationThreadID: 'conversation',
    contextWindow: 50_000,
  });

  const blocks = await read(
    { threadID: 'conversation', given: [{ type: 'skill-catalog', id: 'older' }] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.title)).toStrictEqual(['Skills']);
});

test("it gives a task's thread no catalog, as v1 gave a task without a skill list none", async () => {
  const read = skillsContext({
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Plans a vegetable bed.',
              version: 'v-garden',
              coveredTools: [],
              body: 'Water.',
              files: [],
            },
          ],
        },
      }),
    conversationThreadID: 'conversation',
    contextWindow: 50_000,
  });

  const blocks = await read({ threadID: 'task-7', given: [] }, new AbortController().signal);

  expect(blocks).toStrictEqual([]);
});

test("it cuts the catalog at 2% of the model's context window", async () => {
  const read = skillsContext({
    callList: () =>
      Promise.resolve({
        kind: 'done',
        value: {
          skills: [
            {
              name: 'garden',
              description: 'Plans a vegetable bed.',
              version: 'v-garden',
              coveredTools: [],
              body: 'Water.',
              files: [],
            },
            {
              name: 'orchard',
              description: 'Prunes fruit trees in late winter, '.repeat(6),
              version: 'v-orchard',
              coveredTools: [],
              body: 'Prune.',
              files: [],
            },
          ],
        },
      }),
    conversationThreadID: 'conversation',
    contextWindow: 4500,
  });

  const blocks = await read({ threadID: 'conversation', given: [] }, new AbortController().signal);

  expect(blocks.map((block) => block.text.split('\n').slice(2, -1))).toStrictEqual([
    ['- garden: Plans a vegetable bed.', '- More skills, without descriptions: orchard'],
  ]);
});
