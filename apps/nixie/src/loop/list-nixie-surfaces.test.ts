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
    execute: expect.stringContaining('\nnixie.notebook.find({ query: string;'),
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

  // The conversation asks once it hears the task's report, so a later request may be here by now.
  const [ran, read, stopped, found] = journey.readResults(2);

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

test.each([
  { tool: 'triggers_list', input: {}, shown: '"at":"2027-01-09T09:00:00+11:00 (Saturday)"' },
  {
    tool: 'actions_list',
    input: { newestFirst: true, limit: 1 },
    shown:
      /"cause":\[\{"type":"agents\.agent","id":"[^"]+"\},\{"type":"threads\.thread","id":"conversation"\},\{"type":"conversation\.membership","id":"[^"]+"\},\{"type":"agents\.lifetime","id":"[^"]+"\}\],"at":"2027-01-04T11:00:/u,
  },
  { tool: 'time_now', input: {}, shown: '"now":"2027-01-04T11:00:' },
])('it shows the assistant each time in $tool as a date, as every other tool does', async (row) => {
  const ctx = setupTest();

  const journey = await ctx.start([
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2027-01-09T09:00' } } },
        },
      ],
    },
    { toolUses: [{ name: row.tool, input: row.input }] },
    { text: 'That is the one.' },
  ]);

  await journey.act('conversation.post', { text: 'What is set?' });
  await journey.waitForReply('That is the one.');

  const result = journey.readResults().at(-1);

  // Thirteen digits after a colon are a count of milliseconds.
  expect(result).not.toMatch(/"\w+":\d{13}\b/u);
  expect(result).toMatch(row.shown);
});

test('it shows the assistant when a new task starts as a date, in the list of what was done', async () => {
  const ctx = setupTest();

  const journey = await ctx.start([
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: {
            name: 'Beans',
            brief: 'Plan the bean rows.',
            actions: ['time.now'],
            when: { on: 'time.at', match: { at: '2027-01-09T09:00' } },
          },
        },
      ],
    },

    // Newer than the task are the question of what it may do, and memory's look for facts that bear on it.
    { toolUses: [{ name: 'actions_list', input: { newestFirst: true, limit: 3 } }] },
    { text: 'It is planned.' },
  ]);

  await journey.act('conversation.post', { text: 'Plan the beans on Saturday.' });
  await journey.waitForReply('It is planned.');

  expect(journey.readResults().at(-1)).toContain(
    '\nonce on Sat 9 Jan 2027 at 09:00 (Australia/Sydney)\n',
  );
});

test('it shows the start date and skipped times on the trigger card', async () => {
  const ctx = setupTest();

  const schedule = {
    repeat: { frequency: 'daily', at: ['09:00'], starts: '2027-09-01' },
    zone: 'owner',
    catchUp: 'skip',
  };

  const journey = await ctx.start([
    {
      toolUses: [
        { name: 'triggers_set', input: { when: { on: 'time.repeats', match: { schedule } } } },
      ],
    },
    { toolUses: [{ name: 'actions_list', input: { newestFirst: true, limit: 1 } }] },
    { text: 'It is set.' },
  ]);

  await journey.act('conversation.post', { text: 'Wake each day from September.' });
  await journey.waitForReply('It is set.');

  expect(journey.readResults().at(-1)).toContain(
    'every day at 09:00 from Wed 1 Sep 2027 (Australia/Sydney), skipping missed times',
  );
});

test('it takes the time of a listed trigger back as the time of the same trigger', async () => {
  const ctx = setupTest();
  const when = { on: 'time.at', match: { at: '2027-01-09T09:00:00+11:00 (Saturday)' } };

  const journey = await ctx.start([
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2027-01-09T09:00' } } },
        },
      ],
    },
    { toolUses: [{ name: 'triggers_list', input: {} }] },
    { toolUses: [{ name: 'triggers_set', input: { when } }] },
    { text: 'It stands.' },
  ]);

  await journey.act('conversation.post', { text: 'What is set?' });
  await journey.waitForReply('It stands.');

  expect(journey.readResults().slice(1)).toStrictEqual([
    expect.stringContaining(JSON.stringify(when).slice(1, -1)),
    expect.stringContaining('"isNew":false'),
  ]);
});

test('it gives a script the time of a listed trigger as a date that a program can read', async () => {
  const ctx = setupTest();

  const journey = await ctx.start([
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2027-01-09T09:00' } } },
        },
      ],
    },
    {
      toolUses: [
        {
          name: 'execute',
          input: { code: 'return (await nixie.triggers.list({})).map((one) => one.match)' },
        },
      ],
    },
    { text: 'That is the one.' },
  ]);

  await journey.act('conversation.post', { text: 'What is set?' });
  await journey.waitForReply('That is the one.');

  expect(journey.readResults().at(-1)).toContain('{"at":"2027-01-09T09:00:00+11:00"}');
});

test('it shows the time of a listed trigger as a date once the user approves the list', async () => {
  const ctx = setupTest();

  const journey = await ctx.start([
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2027-01-09T09:00' } } },
        },
      ],
    },
    { toolUses: [{ name: 'triggers_list', input: {} }] },
    { text: 'I asked to see them.' },
    { text: 'That is the one.' },
  ]);

  await journey.writeRule('ask', 'threads.list-waits');
  await journey.act('conversation.post', { text: 'What is set?' });
  await journey.waitForReply('I asked to see them.');
  await journey.answer('approve');

  const request = await journey.waitForRequest(4);

  expect(request).toContain('2027-01-09T09:00:00+11:00 (Saturday)');
  expect(request).not.toContain('1799445600000');
});

test('it shows a time that the user changed on a card as a date', async () => {
  const ctx = setupTest();

  const journey = await ctx.start([
    {
      toolUses: [
        {
          name: 'reminders_set',
          input: {
            threadID: 'conversation',
            name: 'Beans',
            note: 'Pick the beans',
            when: { at: '2027-01-08T09:00' },
          },
        },
      ],
    },
    { text: 'I asked.' },
    { text: 'It is set.' },
  ]);

  await journey.writeRule('ask', 'reminders.set');
  await journey.act('conversation.post', { text: 'Remind me to pick the beans.' });
  await journey.waitForReply('I asked.');
  await journey.answer('approve', [{ path: ['when', 'at'], value: 1_799_445_600_000 }]);

  const request = await journey.waitForRequest(3);

  expect(request).toContain(String.raw`- When: \"2027-01-09T09:00:00+11:00 (Saturday)\"`);
});

test('it tells a script of a time that the user changed on a card as a date', async () => {
  const ctx = setupTest();

  const code =
    "return nixie.reminders.set({ threadID: 'conversation', name: 'Beans', note: 'Pick the beans', when: { at: '2027-01-08T09:00' } })";

  const journey = await ctx.start([
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'I asked.' },
    { text: 'It is set.' },
  ]);

  await journey.writeRule('ask', 'reminders.set');
  await journey.act('conversation.post', { text: 'Remind me to pick the beans.' });
  await journey.waitForReply('I asked.');
  await journey.answer('approve', [{ path: ['when', 'at'], value: 1_799_445_600_000 }]);

  const request = await journey.waitForRequest(3);

  expect(request).toContain('2027-01-09T09:00:00+11:00');
  expect(request).not.toContain('1799445600000');
});
