import { expect, test } from 'bun:test';
import { buildMenuSurface } from '@heynixie/agent/test-utils';
import { createToolSurface } from '@heynixie/tool-surface';
import { startScriptJourney } from '../scripts/test-utils/start-script-journey.ts';
import { listNixieSurfaces } from './list-nixie-surfaces.ts';

function setupTest() {
  return {
    menu: buildMenuSurface({
      operation: 'notebook.find',
      toolName: 'notebook_find',
      input: { text: 'marrow' },
    }),
    regular: createToolSurface({ startsLoaded: ['notebook.find'] }),
    start: startScriptJourney,
  };
}

test('it gives the assistant the regular tools alone, with nothing of execute', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'notebook_find', input: { text: 'marrow' } },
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
    results: ['[]', 'You have no tool named execute.'],
  });
});

test('it gives the assistant execute alone', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'notebook_find', input: { text: 'marrow' } },
          { name: 'execute', input: { code: "return nixie.notebook.find({ text: 'marrow' })" } },
        ],
      },
      { text: 'No marrows.' },
    ],
    { listSurfaces: (execute) => [execute.surface], hasScripts: true },
  );

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  expect({
    tools: journey.readTools().map((tool) => tool.name),
    results: journey.readResults(),
  }).toStrictEqual({
    tools: ['execute', 'execute_result', 'execute_stop'],
    results: [
      'You have no tool named notebook_find. Call it from a script, with execute.',
      expect.stringContaining('"operation":"notebook.find","became":"done"'),
    ],
  });
});

test('it gives the assistant both, and neither shows a tool of the other', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'notebook_find', input: { text: 'marrow' } },
          { name: 'execute', input: { code: "return nixie.notebook.find({ text: 'marrow' })" } },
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

  expect({
    scripting: tools.filter((name) => /^(?:execute|scripts)/u.test(name)),
    results: journey.readResults(),
  }).toStrictEqual({
    scripting: ['execute', 'execute_result', 'execute_stop'],
    results: [
      '[]',
      expect.stringContaining('"operation":"notebook.find","became":"done"'),
      expect.stringContaining("nixie.scripts.run on line 1, which nixie doesn't have"),
    ],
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
    results: ['[]'],
  });
});
