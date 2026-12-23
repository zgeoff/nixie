import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { buildShownCatalog } from './build-shown-catalog.ts';
import { skillsContext } from './skills-context.ts';

function setupTest() {
  const skills = [
    buildMockListedSkill({ name: 'garden', description: 'Plans a vegetable bed.', number: 2 }),
    buildMockListedSkill({
      name: 'orchard',
      description: 'Prunes fruit trees in late winter, '.repeat(6),
    }),
  ];

  return {
    skills,
    catalog: skillsContext({ conversationThreadID: 'conversation', list: () => skills }),
  };
}

test('it gives the conversation the catalog with each skill as a source and one shown item', async () => {
  const ctx = setupTest();

  const blocks = await ctx.catalog(
    { threadID: 'conversation', contextWindow: 50_000, givenItems: [] },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([
    {
      title: 'Skills',
      text: expect.stringContaining('- garden: Plans a vegetable bed.'),
      sources: [
        { type: 'skills.skill', id: 'garden' },
        { type: 'skills.skill', id: 'orchard' },
      ],
      shownItems: [buildShownCatalog(ctx.skills)],
    },
  ]);
});

test('it gives nothing while the model holds the current catalog beside an older one', async () => {
  const ctx = setupTest();
  const older = buildShownCatalog([buildMockListedSkill({ name: 'garden', number: 1 })]);

  const blocks = await ctx.catalog(
    {
      threadID: 'conversation',
      contextWindow: 50_000,
      givenItems: [older, buildShownCatalog(ctx.skills)],
    },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([]);
});

test('it gives the catalog again when the model holds only an older one', async () => {
  const ctx = setupTest();
  const older = buildShownCatalog([buildMockListedSkill({ name: 'garden', number: 1 })]);

  const blocks = await ctx.catalog(
    { threadID: 'conversation', contextWindow: 50_000, givenItems: [older] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.title)).toStrictEqual(['Skills']);
});

test("it gives a task's thread no catalog, as v1 gave a task without a skill list none", async () => {
  const ctx = setupTest();

  const blocks = await ctx.catalog(
    { threadID: 'task-7', contextWindow: 50_000, givenItems: [] },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([]);
});

test("it cuts the catalog at 2% of the model's context window", async () => {
  const ctx = setupTest();

  const blocks = await ctx.catalog(
    { threadID: 'conversation', contextWindow: 4500, givenItems: [] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.text.split('\n').slice(2, -1))).toStrictEqual([
    ['- garden: Plans a vegetable bed.', '- More skills, without descriptions: orchard'],
  ]);
});

test("it fits the catalog to each query's window, so a model change takes effect", async () => {
  const ctx = setupTest();

  await ctx.catalog(
    { threadID: 'conversation', contextWindow: 50_000, givenItems: [] },
    new AbortController().signal,
  );

  const blocks = await ctx.catalog(
    { threadID: 'conversation', contextWindow: 4500, givenItems: [] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.text.split('\n').slice(2, -1))).toStrictEqual([
    ['- garden: Plans a vegetable bed.', '- More skills, without descriptions: orchard'],
  ]);
});
