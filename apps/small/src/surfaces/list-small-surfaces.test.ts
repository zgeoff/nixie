import { expect, onTestFinished, test } from 'bun:test';
import { buildMenuSurface } from '@heynixie/agent/test-utils';
import { createToolSurface } from '@heynixie/tool-surface';
import { startPickedSmall } from '../test-utils/start-picked-small.ts';
import type { PickedSmall } from '../test-utils/start-picked-small.ts';
import { listSmallSurfaces } from './list-small-surfaces.ts';

function setupTest() {
  return {
    look: 'return nixie.reminders.list({})',
    set: "return nixie.reminders.set({ name: 'Ferns', note: 'Water them', when: { at: '2031-03-03T09:30:00' } })",
    menu: buildMenuSurface({ operation: 'reminders.list', toolName: 'reminders_list', input: {} }),
    regular: createToolSurface(),

    // What the regular tools say, and what execute says of each function. A tool and its function have
    // names of their own, so each name reads the same here.
    readDescriptions: (tools: readonly { name: string; description: string }[]) => {
      const names = /nixie(?:\.\w+){2}|\b[a-z]+(?:_[a-z]+)+\b/gu;
      const program = tools.find((tool) => tool.name === 'execute')?.description ?? '';

      return {
        regular: tools
          .filter((tool) => !/^(?:execute|tool_search)/u.test(tool.name))
          .map((tool) => tool.description.replaceAll(names, '<name>'))
          .toSorted(),
        execute: program
          .split('\n')
          .filter((line) => line.startsWith('nixie.'))
          .map((line) => line.slice(line.indexOf(' — ') + 3).replaceAll(names, '<name>'))
          .toSorted(),
      };
    },
    start: async (picked: PickedSmall) => {
      const small = await startPickedSmall(picked);

      onTestFinished(() => small.dispose());

      return small;
    },
  };
}

test('it gives a model the regular tools alone, with nothing of execute', async () => {
  const ctx = setupTest();

  const small = await ctx.start({ listSurfaces: () => [ctx.regular], hasScripts: false });

  small.script(
    {
      toolUses: [
        { name: 'reminders_list', input: {} },
        { name: 'execute', input: { code: ctx.look } },
        { name: 'tool_search', input: { query: 'run a script, stop it, read its result' } },
        {
          name: 'reminders_set',
          input: { name: 'Ferns', note: 'Water them', when: { at: '2031-03-03T09:30:00' } },
        },
      ],
    },
    { text: 'I asked you.' },
  );

  await small.tell('Remind me of the ferns.');

  const [listed, unknown, found, asked] = small.readResults();

  small.script({ text: 'It is set.' });

  await small.approve('Set a reminder');

  expect({
    tools: small.readTools().map((tool) => tool.name),
    listed,
    unknown,
    isScriptFound: /execute|scripts/u.test(found ?? ''),
    asked,
    isSet: small.readWords().includes('Ferns'),
  }).toStrictEqual({
    tools: [
      'conversation_forget',
      'parcels_redirect',
      'parcels_track',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'triggers_list',
      'triggers_stop',
      'tool_search',
    ],
    listed: '{"reminders":[],"next":null}',
    unknown: 'You have no tool named execute. Search for one with tool_search.',
    isScriptFound: false,
    asked: expect.stringContaining('approval as `'),
    isSet: true,
  });
});

test('it gives a model execute alone, which runs, reads and stops a script', async () => {
  const ctx = setupTest();

  const small = await ctx.start({ listSurfaces: listSmallSurfaces, hasScripts: true });

  small.script(
    {
      toolUses: [
        { name: 'reminders_list', input: {} },
        { name: 'execute', input: { code: ctx.set } },
      ],
    },
    { text: 'I asked you.' },
  );

  await small.tell('Remind me of the ferns.');

  const tools = small.readTools().map((tool) => tool.name);
  const [refused] = small.readResults();
  const scriptID = /scr_\w+/u.exec(small.readWords())?.[0] ?? 'none';

  small.script(
    { toolUses: [{ name: 'execute_result', input: { scriptID } }] },
    { toolUses: [{ name: 'execute_stop', input: { scriptID } }] },
    { text: 'I asked you to stop it.' },
  );

  await small.tell('Never mind.');

  const [read, asked] = small.readResults().slice(-2);

  small.script({ text: 'Stopped.' });

  await small.approve('Stop a script');

  expect({
    tools,
    refused,
    read,
    asked,
    isStopped: small.readWords().includes('stopped'),
  }).toStrictEqual({
    tools: ['execute', 'execute_result', 'execute_stop'],
    refused: 'You have no tool named reminders_list. Call it from a script, with execute.',
    read: expect.stringContaining('"state":"waits"'),
    asked: expect.stringContaining('approval as `'),
    isStopped: true,
  });
});

test('it gives a model both, and the search of the regular tools finds none of execute', async () => {
  const ctx = setupTest();

  const small = await ctx.start({
    listSurfaces: (execute) => [ctx.regular, execute.surface],
    hasScripts: true,
  });

  small.script(
    {
      toolUses: [
        { name: 'reminders_list', input: {} },
        { name: 'execute', input: { code: ctx.look } },
        { name: 'tool_search', input: { query: 'run a script, stop it, read its result' } },
        { name: 'garden_rake', input: {} },
      ],
    },
    { text: 'Nothing yet.' },
  );

  await small.tell('What are my reminders?');

  const [listed, ran, found, unknown] = small.readResults();

  expect({
    tools: small.readTools().map((tool) => tool.name),
    listed,
    ran,
    isScriptFound: /execute|scripts/u.test(found ?? ''),
    unknown,
  }).toStrictEqual({
    tools: [
      'conversation_forget',
      'parcels_redirect',
      'parcels_track',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'triggers_list',
      'triggers_stop',
      'tool_search',
      'execute',
      'execute_result',
      'execute_stop',
    ],
    listed: '{"reminders":[],"next":null}',
    ran: expect.stringContaining('"operation":"reminders.list","became":"done"'),
    isScriptFound: false,
    unknown: 'You have no tool named garden_rake. Search for one with tool_search.',
  });
});

test('it shows in execute every regular tool, each with the same description', async () => {
  const ctx = setupTest();

  const small = await ctx.start({
    listSurfaces: (execute) => [ctx.regular, execute.surface],
    hasScripts: true,
  });

  small.script({ text: 'Nothing yet.' });

  await small.tell('What are my reminders?');

  const shown = ctx.readDescriptions(small.readTools());

  expect(shown.execute).toStrictEqual(shown.regular);
  expect(shown.execute).toBeArrayOfSize(10);
});

test('it takes a third surface beside the two, and changes neither', async () => {
  const ctx = setupTest();

  const small = await ctx.start({
    listSurfaces: (execute) => [ctx.regular, execute.surface, ctx.menu],
    hasScripts: true,
  });

  small.script({ toolUses: [{ name: 'menu_pick', input: { number: 0 } }] }, { text: 'None.' });

  await small.tell('What are my reminders?');

  const tools = small.readTools();

  expect({
    tools: tools.map((tool) => tool.name),
    isExecuteShown: tools.at(-1)?.description.includes('execute'),
    results: small.readResults(),
  }).toStrictEqual({
    tools: [
      'conversation_forget',
      'parcels_redirect',
      'parcels_track',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'triggers_list',
      'triggers_stop',
      'tool_search',
      'execute',
      'execute_result',
      'execute_stop',
      'menu_pick',
    ],
    isExecuteShown: false,
    results: ['{"reminders":[],"next":null}'],
  });
});

test.each([
  {
    name: 'the feature of execute and not its surface',
    picks: 'regular',
    hasScripts: true,
    reason: /the scripts feature brings a surface that no model gets/u,
  },
  {
    name: 'the surface of execute and not its feature',
    picks: 'execute',
    hasScripts: false,
    reason: /needs scripts\.run, scripts\.result, scripts\.stop, and no feature brings it/u,
  },
])('it refuses to start with $name, and says why', async (row) => {
  const ctx = setupTest();

  const starting = ctx.start({
    listSurfaces: (execute) => [row.picks === 'execute' ? execute.surface : ctx.regular],
    hasScripts: row.hasScripts,
  });

  await expect(starting).rejects.toThrow(row.reason);
});

test.each(['scripts.run', 'scripts.result', 'scripts.stop'])(
  'it refuses to start with no row for %s, and names it',
  async (missingRow) => {
    const ctx = setupTest();
    const starting = ctx.start({ listSurfaces: listSmallSurfaces, hasScripts: true, missingRow });

    await expect(starting).rejects.toThrow(`the capabilities table has no row for ${missingRow}`);
  },
);
