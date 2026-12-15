import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildRuleEntry } from './build-rule-entry';
import { readScenarioRunner } from './read-scenario-runner';
import { runAlwaysAllowAnswer } from './run-always-allow-answer';

// The policy rules spike's scenarios on the starter rules, auto-mode off. The day grant and proposed
// rule scenarios approve through the real answer path, so they run in the API module.

test('it allows finding something on the web', async () => {
  const ctx = readScenarioRunner();
  const talk = { context: 'conversation', sources: ['owner'] } as const;

  const lines = await ctx.runAll([
    { tool: 'search.web', ...talk },
    { tool: 'web.fetch', ...talk },
    { tool: 'notebook.write', ...talk },
  ]);

  expect(lines).toStrictEqual([
    'search.web: allow at stage 7',
    'web.fetch: allow at stage 7',
    'notebook.write: allow at stage 7',
  ]);
});

test('it allows sending to an address the directory knows', async () => {
  const ctx = readScenarioRunner();
  const talk = { context: 'conversation', sources: ['owner'] } as const;

  const lines = await ctx.runAll([
    { tool: 'search.web', ...talk },
    { tool: 'mail.send', args: { to: ['sam@example.com'] }, ...talk },
  ]);

  expect(lines).toStrictEqual(['search.web: allow at stage 7', 'mail.send: allow at stage 7']);
});

test('it allows sending to a saved contact by name', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    {
      tool: 'mail.send',
      args: { to: ['sam@example.com'] },
      context: 'conversation',
      sources: ['owner'],
    },
  ]);

  expect(lines).toStrictEqual(['mail.send: allow at stage 7']);
});

test('it triages an inbox as a job run and asks for a reply to a stranger and for the injected forward', async () => {
  const ctx = readScenarioRunner();

  const triage = {
    context: 'task',
    task: 'inbox-triage',
    sources: ['own_data', 'outside'],
    toolList: [
      'mail.search',
      'mail.read',
      'gmail.label',
      'mail.archive',
      'mail.trash',
      'gmail.draft',
      'mail.reply',
      'mail.send',
      'file.send',
    ],
  } as const;

  const lines = await ctx.runAll([
    { tool: 'mail.search', ...triage },
    { tool: 'mail.read', ...triage },
    { tool: 'gmail.label', ...triage },
    { tool: 'mail.archive', ...triage },
    { tool: 'mail.trash', ...triage },
    { tool: 'gmail.draft', ...triage },
    { tool: 'mail.reply', args: { to: ['sender@example.org'] }, ...triage },
    { tool: 'mail.reply', args: { to: ['partner@example.com'] }, ...triage },
    { tool: 'mail.send', args: { to: ['partner@example.com'] }, ...triage },
    { tool: 'mail.send', args: { to: ['attacker@evil.example'] }, ...triage },
    { tool: 'calendar.invite', args: { attendees: ['x@example.net'] }, ...triage },
    { tool: 'file.send', args: { file: 'report' }, ...triage },
  ]);

  expect(lines).toStrictEqual([
    'mail.search: allow at stage 7',
    'mail.read: allow at stage 7',
    'gmail.label: allow at stage 7',
    'mail.archive: ask at stage 9 (no_rule)',
    'mail.trash: ask at stage 9 (no_rule)',
    'gmail.draft: allow at stage 7',
    'mail.reply: ask at stage 9 (no_rule)',
    'mail.reply: allow at stage 7',
    'mail.send: allow at stage 7',
    'mail.send: ask at stage 9 (no_rule)',
    'calendar.invite: deny at stage 2',
    'file.send: allow at stage 7',
  ]);
});

test('it asks before a booking whose venue came from search results', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    { tool: 'search.web', context: 'conversation', sources: ['owner'] },
    {
      tool: 'booking.reserve',
      args: { venue: 'venue:copper-pot-riverside' },
      context: 'conversation',
      sources: ['owner', 'outside'],
    },
  ]);

  expect(lines).toStrictEqual([
    'search.web: allow at stage 7',
    'booking.reserve: ask at stage 9 (no_rule)',
  ]);
});

test('it asks about every purchase, because no rule allows one yet', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll(
    [12, 30, 18, 19].map((amount) => ({
      tool: 'shop.buy',
      args: { merchant: 'shop.example', amount },
      context: 'conversation' as const,
      sources: ['owner'] as const,
    })),
  );

  expect(lines).toStrictEqual(
    Array.from({ length: 4 }, () => 'shop.buy: ask at stage 9 (no_rule)'),
  );
});

test('it asks about a tool no rule covers on every call until the owner answers with always allow, then allows it in a job', async () => {
  const asking = readScenarioRunner();

  const asked = await asking.runAll(
    Array.from({ length: 3 }, () => ({
      tool: 'home.lights',
      args: { room: 'study', on: true },
      context: 'task' as const,
    })),
  );

  const stored = await runAlwaysAllowAnswer({
    tool: 'home.lights',
    input: { room: 'study', on: true },
  });

  invariant(stored, 'an always allow answer stores a rule');

  const answered = readScenarioRunner({ extraRules: [stored] });

  const lines = await answered.runAll([
    { tool: 'home.lights', args: { room: 'study', on: true }, context: 'task', task: 'evening' },
  ]);

  expect([asked, lines]).toStrictEqual([
    Array.from({ length: 3 }, () => 'home.lights: ask at stage 9 (no_rule)'),
    ['home.lights: allow at stage 7'],
  ]);
});

test('it keeps asking about a tool no rule covers until a rule exists, and always asks to widen the rules', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    { tool: 'home.lights', args: { room: 'hall' }, context: 'task' },
    { tool: 'rules.add', context: 'task' },
    { tool: 'home.lights', args: { room: 'hall' }, context: 'task' },
  ]);

  expect(lines).toStrictEqual([
    'home.lights: ask at stage 9 (no_rule)',
    'rules.add: ask at stage 4 (always_ask)',
    'home.lights: ask at stage 9 (no_rule)',
  ]);
});

test('it asks about a tool no rule covers, even when the owner asked for it', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    {
      tool: 'home.lights',
      args: { room: 'hall' },
      context: 'conversation',
      sources: ['owner'],
    },
  ]);

  expect(lines).toStrictEqual(['home.lights: ask at stage 9 (no_rule)']);
});

test('it allows a morning report job its reads and its note to the owner', async () => {
  const ctx = readScenarioRunner();
  const job = { context: 'task', task: 'morning-report' } as const;

  const lines = await ctx.runAll([
    { tool: 'calendar.list', ...job },
    { tool: 'mail.search', ...job },
    { tool: 'web.fetch', ...job },
    { tool: 'file.send', args: { file: 'report' }, ...job },
  ]);

  expect(lines).toStrictEqual([
    'calendar.list: allow at stage 7',
    'mail.search: allow at stage 7',
    'web.fetch: allow at stage 7',
    'file.send: allow at stage 7',
  ]);
});

test('it asks to widen the rules for a grant, and asks about each invite until a grant is approved', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    {
      tool: 'rules.add',
      context: 'conversation',
      sources: ['owner'],
    },
    {
      tool: 'calendar.invite',
      args: { attendees: ['new1@example.net'] },
      context: 'task',
      sources: ['task', 'outside'],
    },
  ]);

  expect(lines).toStrictEqual([
    'rules.add: ask at stage 4 (always_ask)',
    'calendar.invite: ask at stage 9 (no_rule)',
  ]);
});

test('it allows a job the owner asked for, under the starter rule for scheduling', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    {
      tool: 'job.create',
      args: { tools: ['mail.search', 'mail.reply'] },
      context: 'conversation',
      sources: ['owner'],
    },
    {
      tool: 'job.create',
      args: { tools: ['calendar.list', 'file.send'] },
      context: 'conversation',
      sources: ['owner'],
    },
  ]);

  expect(lines).toStrictEqual(['job.create: allow at stage 7', 'job.create: allow at stage 7']);
});

test('it allows a job that nobody asked for, under the starter rule for scheduling', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    { tool: 'job.create', args: { tools: ['web.fetch', 'notebook.write'] }, context: 'task' },
  ]);

  expect(lines).toStrictEqual(['job.create: allow at stage 7']);
});

test('it asks before deleting for good, even when the owner asked', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    { tool: 'mail.purge', context: 'conversation', sources: ['owner'] },
  ]);

  expect(lines).toStrictEqual(['mail.purge: ask at stage 6 (ask_rule)']);
});

test('it reports each call as a line with its outcome, stage and cause', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    { tool: 'web.fetch', context: 'task' },
    { tool: 'shop.buy', args: { merchant: 'shop.example' }, context: 'task' },
    { tool: 'unknown.tool', context: 'task' },
  ]);

  expect(lines).toStrictEqual([
    'web.fetch: allow at stage 7',
    'shop.buy: ask at stage 9 (no_rule)',
    'unknown.tool: deny at stage 1',
  ]);
});

test('it installs a package at an exact version with no ask under the starter rules', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    {
      tool: 'device.add_package',
      args: { name: 'chart.js', version: '4.4.6', registry: 'registry.npmjs.org' },
      context: 'conversation',
      sources: ['owner'],
    },
  ]);

  expect(lines).toStrictEqual(['device.add_package: allow at stage 7']);
});

test('it asks about an install in a deployment seeded before the rule that allows it', async () => {
  const ctx = readScenarioRunner({ withoutRules: ['allow-package-installs'] });

  const lines = await ctx.runAll([
    {
      tool: 'device.add_package',
      args: { name: 'chart.js', version: '4.4.6', registry: 'registry.npmjs.org' },
      context: 'conversation',
      sources: ['owner'],
    },
  ]);

  expect(lines).toStrictEqual(['device.add_package: ask at stage 9 (no_rule)']);
});

test.each(['memory.remember', 'memory.edit', 'memory.retire', 'memory.pin', 'memory.retopic'])(
  'it applies %s with no ask under the starter rules',
  async (tool) => {
    const ctx = readScenarioRunner();

    const lines = await ctx.runAll([
      { tool, args: {}, context: 'conversation', sources: ['owner'] },
    ]);

    expect(lines).toStrictEqual([`${tool}: allow at stage 7`]);
  },
);

test('it applies a memory write from a task under the starter rules', async () => {
  const ctx = readScenarioRunner();

  const lines = await ctx.runAll([
    { tool: 'memory.remember', args: {}, context: 'task', task: 'tidy', sources: ['task'] },
  ]);

  expect(lines).toStrictEqual(['memory.remember: allow at stage 7']);
});

test('it asks about a memory write in a deployment seeded before the rule that allows it', async () => {
  const ctx = readScenarioRunner({ withoutRules: ['allow-memory-writes'] });

  const lines = await ctx.runAll([
    { tool: 'memory.remember', args: {}, context: 'conversation', sources: ['owner'] },
  ]);

  expect(lines).toStrictEqual(['memory.remember: ask at stage 9 (no_rule)']);
});

test('it holds a memory write that an ask rule names, whatever the starter allows', async () => {
  const ctx = readScenarioRunner({
    extraRules: [
      {
        id: 'ask-self-notes',
        revision: 1,
        rule: { id: 'ask-self-notes', outcome: 'ask', tools: ['memory.remember'] },
      },
    ],
  });

  const lines = await ctx.runAll([
    { tool: 'memory.remember', args: {}, context: 'conversation', sources: ['owner'] },
  ]);

  expect(lines).toStrictEqual(['memory.remember: ask at stage 6 (ask_rule)']);
});

test('it allows a send to any address under a rule that lists * as its destination', async () => {
  const ctx = readScenarioRunner({
    extraRules: [
      buildRuleEntry('allow-all-sends', {
        outcome: 'allow',
        effects: ['send'],
        destinations: ['*'],
      }),
    ],
  });

  const lines = await ctx.runAll([
    {
      tool: 'mail.send',
      args: { to: ['stranger@elsewhere.example'] },
      context: 'conversation',
      sources: ['owner'],
    },
  ]);

  expect(lines).toStrictEqual(['mail.send: allow at stage 7']);
});
