import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { buildCatalogMark } from './build-catalog-mark.ts';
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
    read: (contextWindow: number) =>
      skillsContext({
        conversationThreadID: 'conversation',
        readContextWindow: () => contextWindow,
        list: () => skills,
      }),
    readEach: (readContextWindow: () => number) =>
      skillsContext({
        conversationThreadID: 'conversation',
        readContextWindow,
        list: () => skills,
      }),
  };
}

test('it gives the conversation the catalog with each skill as a source and one mark', async () => {
  const ctx = setupTest();

  const blocks = await ctx.read(50_000)(
    { threadID: 'conversation', givenMarks: [] },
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
      marks: [buildCatalogMark(ctx.skills)],
    },
  ]);
});

test('it gives nothing while the model holds the current catalog beside an older one', async () => {
  const ctx = setupTest();
  const older = buildCatalogMark([buildMockListedSkill({ name: 'garden', number: 1 })]);

  const blocks = await ctx.read(50_000)(
    { threadID: 'conversation', givenMarks: [older, buildCatalogMark(ctx.skills)] },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([]);
});

test('it gives the catalog again when the model holds only an older one', async () => {
  const ctx = setupTest();
  const older = buildCatalogMark([buildMockListedSkill({ name: 'garden', number: 1 })]);

  const blocks = await ctx.read(50_000)(
    { threadID: 'conversation', givenMarks: [older] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.title)).toStrictEqual(['Skills']);
});

test("it gives a task's thread no catalog, as v1 gave a task without a skill list none", async () => {
  const ctx = setupTest();

  const blocks = await ctx.read(50_000)(
    { threadID: 'task-7', givenMarks: [] },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([]);
});

test("it cuts the catalog at 2% of the model's context window", async () => {
  const ctx = setupTest();

  const blocks = await ctx.read(4500)(
    { threadID: 'conversation', givenMarks: [] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.text.split('\n').slice(2, -1))).toStrictEqual([
    ['- garden: Plans a vegetable bed.', '- More skills, without descriptions: orchard'],
  ]);
});

test('it fits the catalog to the window it reads at each call, so a model change takes effect', async () => {
  const ctx = setupTest();
  const windows = [50_000, 4500];
  const catalog = ctx.readEach(() => windows.shift() ?? 0);

  await catalog({ threadID: 'conversation', givenMarks: [] }, new AbortController().signal);

  const blocks = await catalog(
    { threadID: 'conversation', givenMarks: [] },
    new AbortController().signal,
  );

  expect(blocks.map((block) => block.text.split('\n').slice(2, -1))).toStrictEqual([
    ['- garden: Plans a vegetable bed.', '- More skills, without descriptions: orchard'],
  ]);
});
