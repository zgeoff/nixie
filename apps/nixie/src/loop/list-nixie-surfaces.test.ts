import { expect, test } from 'bun:test';
import { buildMenuSurface } from '@heynixie/agent/test-utils';
import { createToolSurface } from '@heynixie/tool-surface';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startScriptJourney } from '../scripts/test-utils/start-script-journey.ts';
import { listNixieSurfaces } from './list-nixie-surfaces.ts';

function setupTest() {
  // No script can read what a tool returned, so execute leaves this sentence out.
  const readAgain = / To read (?:again )?what your (?:own )?tools returned, use results_read\./u;

  // A tool and its function have names of their own, so each name reads the same here.
  const names = /nixie(?:\.\w+){2}|\b[a-z]+(?:_[a-z]+)+\b/gu;

  return {
    menu: buildMenuSurface({
      operation: 'notebook.find',
      toolName: 'notebook_find',
      input: { query: 'marrow' },
    }),
    regular: createToolSurface(),

    // What the help of execute says of each function, in the result of a script that returns it.
    readHelpDescriptions: (result = '') => {
      const returned = result.split('\n').find((line) => line.startsWith('["'));

      return z
        .array(z.string())
        .parse(JSON.parse(returned ?? '[]'))
        .map((line) => line.slice('// '.length).replaceAll(names, '<name>'))
        .toSorted();
    },

    // What the regular tools say, and what execute says of each function.
    readDescriptions: (tools: readonly { name: string; description: string }[]) => {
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

test('it shows in the help of execute every regular tool that a script may call, each with the same description', async () => {
  const ctx = setupTest();

  // A script returns at most 100,000 characters, so it leaves out the input and result of each function.
  const code = `const listed = await nixie.scripts.help({});
    const areas = /The areas are ([^.]+)\\./.exec(listed)[1].split(', ');
    const helps = await Promise.all(areas.map((area) => nixie.scripts.help({ area })));
    return helps.join('\\n').split('\\n').filter((line) => line.startsWith('// '));`;

  const journey = await ctx.start(
    [{ toolUses: [{ name: 'execute', input: { code } }] }, { text: 'No marrows.' }],
    { listSurfaces: listNixieSurfaces, hasScripts: true },
    'inline',
  );

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  // No script may look at what a model was sent.
  const tools = journey
    .readTools()
    .filter((tool) => !/^(?:instructions_render|models_inspect_\w+)$/u.test(tool.name));

  const shown = ctx.readHelpDescriptions(journey.readResults()[0]);

  expect(shown).toStrictEqual(ctx.readDescriptions(tools).regular);
  expect(shown).not.toBeEmpty();
});

test('it reads and stops a waiting script for an assistant with execute alone', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'execute', input: { code: "return nixie.post.send({ to: 'the allotment' })" } },
        ],
      },
      { text: 'I asked you.' },
    ],
    { listSurfaces: (execute) => [execute.surface], hasScripts: true },
    'inline',
  );

  await journey.writeRule('allow', 'scripts.stop');
  await journey.act('conversation.post', { text: 'Post the marrows to the allotment.' });
  await journey.waitForReply('I asked you.');

  const scriptID = /scr_\w+/u.exec(journey.readResults().join('\n'))?.[0] ?? 'none';

  journey.script(
    { toolUses: [{ name: 'execute_result', input: { scriptID } }] },
    { toolUses: [{ name: 'execute_stop', input: { scriptID } }] },
    { text: 'I stopped it.' },
  );

  await journey.act('conversation.post', { text: 'Keep the marrows.' });
  await journey.waitForReply('I stopped it.');

  const [read, stopped] = journey.readResults().slice(-2);

  const questions = await journey.listQuestions();

  expect({ read, stopped, questions, sent: journey.office.sent }).toStrictEqual({
    read: expect.stringContaining('"state":"waits"'),
    stopped: expect.stringContaining('"state":"stopped"'),
    questions: [],
    sent: [],
  });
});

test('it finds no tool of execute in a search of the regular tools', async () => {
  const ctx = setupTest();

  const journey = await ctx.start(
    [
      {
        toolUses: [
          { name: 'tool_search', input: { query: 'run a script, stop it, read its result' } },
        ],
      },
      { text: 'No marrows.' },
    ],
    { listSurfaces: listNixieSurfaces, hasScripts: true },
    'inline',
  );

  // This model loads a tool by search.
  await journey.act('models.choose', {
    conversation: { provider: 'shed', model: 'orchard-small' },
  });

  await journey.act('conversation.post', { text: 'What of the marrows?' });
  await journey.waitForReply('No marrows.');

  const [found] = journey.readResults();

  expect(found).toMatch(/^Loaded, best match first: results_read[,.]/u);
  expect(found).not.toMatch(/execute|scripts/u);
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

test.each([
  {
    name: 'the scripts feature and no execute',
    picks: 'regular',
    hasScripts: true,
    reason: /the scripts feature brings a surface that no model gets/u,
  },
  {
    name: 'execute and no scripts feature',
    picks: 'execute',
    hasScripts: false,
    reason: /needs scripts\.run, scripts\.result, scripts\.stop, and no feature brings it/u,
  },
])('it refuses to start with $name, and says why', async (row) => {
  const ctx = setupTest();

  const starting = ctx.start([], {
    listSurfaces: (execute) => [row.picks === 'execute' ? execute.surface : ctx.regular],
    hasScripts: row.hasScripts,
  });

  await expect(starting).rejects.toThrow(row.reason);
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
      /"cause":\[\{"type":"agents\.agent","id":"[^"]+"\},\{"type":"threads\.thread","id":"conversation"\},\{"type":"conversation\.membership","id":"[^"]+"\},\{"type":"conversation\.thread","id":"conversation"\},\{"type":"agents\.lifetime","id":"[^"]+"\}\],"at":"2027-01-04T11:00:/u,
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

  // It next fires on 8 January at 9:00, so a later time on the 9th is a move it takes.
  const monthly = {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'monthly', byMonthDay: [8], at: ['09:00'] } } },
  };

  const journey = await ctx.start([
    { toolUses: [{ name: 'triggers_set', input: { note: 'Pick the beans', when: monthly } }] },
    { text: 'It waits.' },
  ]);

  await journey.writeRule('ask', 'time.postpone');
  await journey.act('conversation.post', { text: 'Come back to pick the beans.' });
  await journey.waitForReply('It waits.');

  const listed = await journey.act('threads.list-waits', {});

  const [trigger] = z.array(z.object({ triggerID: z.string() })).parse(listed);

  invariant(trigger !== undefined, 'the trigger is set');

  journey.script(
    { toolUses: [{ name: 'tool_search', input: { query: 'triggers_postpone' } }] },
    {
      toolUses: [
        {
          name: 'triggers_postpone',
          input: { triggerID: trigger.triggerID, until: '2027-01-08T10:00' },
        },
      ],
    },
    { text: 'I asked.' },
    { text: 'It is moved.' },
  );

  await journey.act('conversation.post', { text: 'Make it later.' });
  await journey.waitForReply('I asked.');
  await journey.answer('approve', [{ path: ['until'], value: 1_799_445_600_000 }]);

  const request = await journey.waitForRequest(6);

  expect(request).toContain(String.raw`- New time: \"2027-01-09T09:00:00+11:00 (Saturday)\"`);
});

test('it tells a script of a time that the user changed on a card as a date', async () => {
  const ctx = setupTest();

  const monthly = {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'monthly', byMonthDay: [8], at: ['09:00'] } } },
  };

  const code = `const made = await nixie.triggers.set({ note: 'Pick the beans', when: ${JSON.stringify(monthly)} });
    return nixie.triggers.postpone({ triggerID: made.triggerID, until: '2027-01-08T10:00' })`;

  // Two guest starts, one before the approval and one to replay after it, took 5.4 s on CI, over the
  // unit lane's 5 s. The guest isn't under test here, so the script replays in-process.
  const journey = await ctx.start(
    [
      { toolUses: [{ name: 'execute', input: { code } }] },
      { text: 'I asked.' },
      { text: 'It is moved.' },
    ],
    undefined,
    'inline',
  );

  await journey.writeRule('ask', 'time.postpone');
  await journey.act('conversation.post', { text: 'Come back to pick the beans.' });
  await journey.waitForReply('I asked.');
  await journey.answer('approve', [{ path: ['until'], value: 1_799_445_600_000 }]);

  const request = await journey.waitForRequest(3);

  expect(request).toContain('2027-01-09T09:00:00+11:00');
  expect(request).not.toContain('1799445600000');
});
