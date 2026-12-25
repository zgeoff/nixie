import { expect, test } from 'bun:test';
import { pickTaskChoice } from './pick-task-choice.ts';

test.each([
  { title: 'a tool by its name', asked: 'web_get', names: ['web.get'], source: 'nixie' },
  { title: 'a tool by its operation', asked: 'web.get', names: ['web.get'], source: 'nixie' },
  { title: 'each tool of an area', asked: 'web', names: ['web.get', 'web.put'], source: 'nixie' },
  { title: 'the same with a star', asked: 'web.*', names: ['web.get', 'web.put'], source: 'nixie' },
  {
    title: 'the area of tasks without the tools that act on other tasks',
    asked: 'tasks',
    names: ['tasks.list'],
    source: 'nixie',
  },
  {
    title: 'a tool that acts on other tasks by its full name alone',
    asked: 'tasks.create',
    names: ['tasks.create'],
    source: 'nixie',
  },
  { title: "a server's tool", asked: 'garden.dig', names: ['garden.dig'], source: 'server' },
  {
    title: "a server's tool by its name",
    asked: 'garden_dig',
    names: ['garden.dig'],
    source: 'server',
  },
  { title: 'a whole server', asked: 'garden.*', names: ['garden.dig'], source: 'server' },
  { title: 'a trigger', asked: 'mail.arrived', names: ['mail.arrived'], source: 'trigger' },
  { title: 'each trigger of an area', asked: 'mail', names: ['mail.arrived'], source: 'trigger' },
])('it gives a task $title', (row) => {
  const picked = pickTaskChoice([row.asked], {
    tools: [
      { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
      { name: 'web_put', operation: 'web.put', broughtBy: null, canRun: false },
      { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
      { name: 'tasks_list', operation: 'tasks.list', broughtBy: null, canRun: true },
      { name: 'tasks_create', operation: 'tasks.create', broughtBy: null, canRun: true },
      { name: 'tasks_stop', operation: 'tasks.stop', broughtBy: null, canRun: true },
    ],
    triggers: ['time.at', 'mail.arrived'],
  });

  expect(picked).toStrictEqual({
    kind: 'choice',
    actions: row.names.map((name) => ({ name, source: row.source })),
  });
});

test('it gives a task everything when it names nothing, and one tool named twice once', () => {
  const facts = {
    tools: [{ name: 'web_get', operation: 'web.get', broughtBy: null, canRun: false }],
    triggers: [],
  };

  expect({
    everything: pickTaskChoice(null, facts),
    once: pickTaskChoice(['web_get', 'web.get'], facts),
  }).toStrictEqual({
    everything: { kind: 'choice', actions: null },
    once: { kind: 'choice', actions: [{ name: 'web.get', source: 'nixie' }] },
  });
});

test('it names every entry that no tool, area or trigger answers to', () => {
  const picked = pickTaskChoice(['web_get', 'web_put', 'we'], {
    tools: [{ name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true }],
    triggers: [],
  });

  expect(picked).toStrictEqual({ kind: 'unknown', unknown: ['web_put', 'we'] });
});
