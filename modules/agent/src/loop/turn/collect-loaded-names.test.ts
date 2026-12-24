import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';

async function setupTest() {
  const rake = { name: 'shed_rake', description: 'Rakes the leaves.', inputSchema: {} };
  const done = { kind: 'done', isError: false, sources: [], isPrivate: false } as const;

  // The model's search loads the rake, in the form that rakeForm holds then.
  const rakeForm = { description: rake.description };
  const loadedAtUse: (readonly string[] | null)[] = [];

  const garden = await startGarden({
    tools: [
      {
        ...rake,
        isWaiting: true,
        answer: (use) => {
          loadedAtUse.push(use.loaded?.map((tool) => tool.name) ?? null);

          return { ...done, text: 'Raked.' };
        },
      },
      {
        name: 'tool_search',
        description: 'Finds tools.',
        inputSchema: {},
        answer: () => ({
          ...done,
          text: 'Loaded: shed_rake.',
          loads: [{ ...rake, description: rakeForm.description }],
        }),
      },
    ],
  });

  return {
    ...garden,
    rakeForm,
    loadedAtUse,

    // The names of the tools that each request holds: those it opened with, then those its results load.
    readHeldTools: () =>
      garden.requests.map((request) => {
        const loads = request.messages.flatMap((message) =>
          message.role === 'result' ? (message.loads ?? []) : [],
        );

        return [...request.tools, ...loads].map((tool) => tool.name);
      }),

    // The first message of the first request.
    readLead: () => {
      const first = garden.requests[0]?.messages[0];

      return first?.role === 'user' ? first.text : null;
    },
  };
}

test('it sends each form that a search loaded from that result on, in the form it loaded with', async () => {
  const ctx = await setupTest();

  const search = { toolUses: [{ name: 'tool_search', input: {} }] };

  ctx.script(search, search, { toolUses: [{ name: 'shed_rake', input: {} }] }, { text: 'Raked.' });

  const held = ctx.scriptHeld({ text: 'Good night.' });

  await ctx.say('Rake the leaves.');
  await ctx.settle();

  ctx.rakeForm.description = 'Rakes the leaves and the gravel.';

  await ctx.say('Thanks.');

  held.release();

  await ctx.settle();

  const loads = ctx.requests
    .at(-1)
    ?.messages.flatMap((message) =>
      message.role === 'result' ? [message.loads?.map((tool) => tool.description) ?? null] : [],
    );

  expect({
    loads,
    held: ctx.readHeldTools().map((names) => names.includes('shed_rake')),
    loadedAtUse: ctx.loadedAtUse.map((names) => names?.at(-1)),
  }).toStrictEqual({
    loads: [['Rakes the leaves.'], null, null],
    held: [false, true, true, true, true],
    loadedAtUse: ['shed_rake'],
  });
});

test('it keeps a tool that a search loaded through two compactions', async () => {
  const ctx = await setupTest();

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  ctx.model.contextWindow = 1000;

  ctx.script(
    { toolUses: [{ name: 'tool_search', input: {} }] },
    { text: 'I have the rake.', usage },
    { text: 'You asked for the rake.' },
    { text: 'Still.', usage },
    { text: 'You asked for the rake twice.' },
    { toolUses: [{ name: 'shed_rake', input: {} }] },
    { text: 'Raked.' },
  );

  await ctx.say('Find the rake.');
  await ctx.settle();
  await ctx.say('Do you have it?');
  await ctx.settle();
  await ctx.say('Rake the leaves.');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    summaries: records.filter((record) => record.kind === 'compacted').length,
    hasRake: ctx.loadedAtUse.map((names) => names?.includes('shed_rake')),
  }).toStrictEqual({ summaries: 2, hasRake: [true] });
});

test('it tells a tool use of no tool that the search in the same answer loaded', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        { name: 'tool_search', input: {} },
        { name: 'shed_rake', input: {} },
      ],
    },
    { text: 'Raked.' },
  );

  await ctx.say('Rake the leaves.');
  await ctx.settle();

  expect(ctx.loadedAtUse).toStrictEqual([['garden_dig', 'tool_search', 'turn_end_silently']]);
});

test.each([
  { change: 'a changed prompt', next: { persona: 'You keep bees.' }, model: {} },
  { change: 'another model', next: {}, model: { name: 'greenhouse-2' } },
])('it carries a loaded tool into the transcript that $change opens', async (row) => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'tool_search', input: {} }] },
    { text: 'I have the rake.' },
    { text: 'Still.' },
  );

  await ctx.say('Find the rake.');
  await ctx.settle();
  await ctx.restart(row.next);

  Object.assign(ctx.model, row.model);

  await ctx.say('Do you have it?');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    tools: ctx.requests.at(-1)?.tools.map((tool) => tool.name),
    carried: records.flatMap((record) => (record.kind === 'opened' ? [record.carried] : [])),
  }).toStrictEqual({
    tools: ['garden_dig', 'tool_search', 'shed_rake', 'turn_end_silently'],
    carried: [[], ['shed_rake']],
  });
});

test('it carries no loaded tool into the transcript that a fresh start opens', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'tool_search', input: {} }] },
    { text: 'I have the rake.' },
    { text: 'Hello.' },
  );

  await ctx.say('Find the rake.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.requests.at(-1)?.tools.map((tool) => tool.name)).toStrictEqual([
    'garden_dig',
    'tool_search',
    'turn_end_silently',
  ]);
});

test('it opens with each group and the waiting tools', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.readLead()).toContain(
    'Your tools, by group:\n- shed: the tools in the shed.\n\nDeferred tools. You cannot call one of these until tool_search loads it:\n- shed_rake\n',
  );
});

test('it gives every tool in full, and names no group, to a model that loads none', async () => {
  const ctx = await setupTest();

  ctx.model.canLoadTools = false;

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  expect({
    tools: ctx.readHeldTools(),
    namesGroups: ctx.readLead()?.includes('Your tools, by group'),
  }).toStrictEqual({
    tools: [['garden_dig', 'shed_rake', 'tool_search', 'turn_end_silently']],
    namesGroups: false,
  });
});
