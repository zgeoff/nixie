import { expect, test } from 'bun:test';
import { buildMenuSurface } from '@heynixie/agent/test-utils';
import { createToolSurface } from '@heynixie/tool-surface';
import { startScriptJourney } from '../scripts/test-utils/start-script-journey.ts';
import { listNixieSurfaces } from './list-nixie-surfaces.ts';

function setupTest() {
  // No script can read what a tool returned, so execute leaves this sentence out.
  const readAgain = ' To read again what your tools returned, use results_read.';

  return {
    menu: buildMenuSurface({
      operation: 'notebook.find',
      toolName: 'notebook_find',
      input: { query: 'marrow' },
    }),
    regular: createToolSurface(),

    // What the regular tools say, and what execute says of each function. A tool and its function have
    // names of their own, so each name reads the same here.
    readDescriptions: (tools: readonly { name: string; description: string }[]) => {
      const names = /nixie(?:\.\w+){2}|\b[a-z]+(?:_[a-z]+)+\b/gu;
      const program = tools.find((tool) => tool.name === 'execute')?.description ?? '';

      return {
        regular: tools
          .filter((tool) => !/^(?:execute|results_read|tool_search)/u.test(tool.name))
          .map((tool) => tool.description.replace(readAgain, '').replaceAll(names, '<name>'))
          .toSorted(),
        execute: program
          .split('\n')
          .filter((line) => line.startsWith('nixie.'))
          .map((line) => line.slice(line.indexOf(' — ') + 3).replaceAll(names, '<name>'))
          .toSorted(),
      };
    },
    start: startScriptJourney,
  };
}

test('it gives the assistant the regular tools alone, with nothing of execute', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'notebook_find', input: { query: 'marrow' } },
          { name: 'execute', input: { code: 'return 1' } },
        ],
      },
      { text: 'No marrows.' },
    ],
    { listSurfaces: () => [ctx.regular], hasScripts: false },
  );

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  const tools = journey.readTools().map((tool) => tool.name);

  expect({
    hasRegular: tools.includes('notebook_find'),
    scripting: tools.filter((name) => /^(?:execute|scripts)/u.test(name)),
    results: journey.readResults(),
  }).toStrictEqual({
    hasRegular: true,
    scripting: [],
    results: [expect.stringContaining('"notes":[]'), 'You have no tool named execute.'],
  });
});

test('it gives the assistant execute alone', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'notebook_find', input: { query: 'marrow' } },
          { name: 'execute', input: { code: "return nixie.notebook.find({ query: 'marrow' })" } },
        ],
      },
      { text: 'No marrows.' },
    ],
    { listSurfaces: (execute) => [execute.surface], hasScripts: true },
  );

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  const tools = journey.readTools();
  const [refused, ran] = journey.readResults();

  expect({
    tools: tools.map((tool) => tool.name),
    execute: tools[0]?.description,
    refused,
    ran,
  }).toStrictEqual({
    tools: ['execute', 'execute_result', 'execute_stop'],
    execute: expect.stringContaining('\nnixie.notebook.find({ '),
    refused: 'You have no tool named notebook_find. Call it from a script, with execute.',
    ran: expect.stringContaining('"operation":"notebook.find","became":"done"'),
  });
});

test('it gives the assistant both, and neither shows a tool of the other', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'notebook_find', input: { query: 'marrow' } },
          { name: 'execute', input: { code: "return nixie.notebook.find({ query: 'marrow' })" } },
          { name: 'execute', input: { code: "return nixie.scripts.run({ code: 'return 1' })" } },
        ],
      },
      { text: 'No marrows.' },
    ],
    { listSurfaces: listNixieSurfaces, hasScripts: true },
  );

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  const tools = journey.readTools().map((tool) => tool.name);
  const [found, ran, refused] = journey.readResults();

  expect({
    scripting: tools.filter((name) => /^(?:execute|scripts)/u.test(name)),
    found,
    ran,
    refused,
  }).toStrictEqual({
    scripting: ['execute', 'execute_result', 'execute_stop'],
    found: expect.stringContaining('"notes":[]'),
    ran: expect.stringContaining('"operation":"notebook.find","became":"done"'),
    refused: expect.stringContaining("nixie.scripts.run on line 1, which nixie doesn't have"),
  });
});

test('it shows in execute what the regular tools start with, each with the same description', async () => {
  const ctx = setupTest();

  const journey = await ctx.start([{ text: 'No marrows.' }], {
    listSurfaces: listNixieSurfaces,
    hasScripts: true,
  });

  // This model loads a tool by search, so it starts with only those that start loaded.
  await journey.act('models.choose', {
    conversation: { provider: 'shed', model: 'orchard-small' },
  });

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  const shown = ctx.readDescriptions(journey.readTools());

  expect(shown.execute).toStrictEqual(shown.regular);
  expect(shown.execute).not.toBeEmpty();
});

test('it gives a task that may run scripts all three tools of execute', async () => {
  const ctx = setupTest();

  const journey = await ctx.start([
    {
      toolUses: [
        { name: 'execute', input: { code: 'return 1 + 1' } },
        { name: 'execute_result', input: { scriptID: 'scr_none' } },
        { name: 'execute_stop', input: { scriptID: 'scr_none' } },
        { name: 'notebook_find', input: { query: 'marrow' } },
      ],
    },
    { text: 'Two.' },
  ]);

  await journey.act('tasks.create', {
    name: 'Sums',
    brief: 'Add one and one.',
    actions: ['scripts.run'],
  });

  await journey.waitForRequest(2);

  const [ran, read, stopped, found] = journey.readResults();

  expect({ ran, read, stopped, found }).toStrictEqual({
    ran: expect.stringContaining('"state":"returned"'),
    read: "This call did not run, because its input doesn't fit:\n- scriptID names no script that you started.",
    stopped:
      "This call did not run, because its input doesn't fit:\n- scriptID names no script that you started.",
    found: 'You have no tool named notebook_find.',
  });
});

test('it takes a third surface beside the two, and changes neither', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [{ toolUses: [{ name: 'menu_pick', input: {} }] }, { text: 'No marrows.' }],
    { listSurfaces: (execute) => [ctx.regular, execute.surface, ctx.menu], hasScripts: true },
  );

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  const tools = journey.readTools();

  expect({
    hasRegular: tools.some((tool) => tool.name === 'notebook_find'),
    others: tools
      .map((tool) => tool.name)
      .filter((name) => /^(?:execute|scripts|menu)/u.test(name)),
    isExecuteShown: tools.at(-1)?.description.includes('execute'),
    results: journey.readResults(),
  }).toStrictEqual({
    hasRegular: true,
    others: ['execute', 'execute_result', 'execute_stop', 'menu_pick'],
    isExecuteShown: false,
    results: [expect.stringContaining('"notes":[]')],
  });
});

test.each(['scripts.run', 'scripts.result', 'scripts.stop'])(
  'it refuses to start with no row for %s, and names it',
  async (missingRow) => {
    const ctx = setupTest();

    const starting = ctx.start([], {
      listSurfaces: listNixieSurfaces,
      hasScripts: true,
      missingRow,
    });

    await expect(starting).rejects.toThrow(`the capabilities table has no row for ${missingRow}`);
  },
);
