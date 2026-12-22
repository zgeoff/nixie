import { expect, test } from 'bun:test';
import { pickTaskChoice } from './pick-task-choice.ts';

test.each([
  { title: 'a tool by its name', asked: 'web_get', name: 'web.get', source: 'nixie' },
  { title: 'a tool by its operation', asked: 'web.get', name: 'web.get', source: 'nixie' },
  { title: 'an area', asked: 'web', name: 'web', source: 'nixie' },
  { title: 'an area with its star', asked: 'web.*', name: 'web', source: 'nixie' },
  { title: "a server's tool", asked: 'garden.dig', name: 'garden.dig', source: 'server' },
  {
    title: "a server's tool by its name",
    asked: 'garden_dig',
    name: 'garden.dig',
    source: 'server',
  },
  { title: 'a whole server', asked: 'garden.*', name: 'garden', source: 'server' },
  { title: 'what it waits for', asked: 'mail.arrived', name: 'mail.arrived', source: 'trigger' },
])('it gives a task $title', (row) => {
  const picked = pickTaskChoice([row.asked], {
    tools: [
      { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
      { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
    ],
    waitsFor: 'mail.arrived',
  });

  expect<unknown>(picked).toStrictEqual({
    kind: 'choice',
    actions: [{ name: row.name, source: row.source }],
  });
});

test('it gives a task everything when it names nothing, and one tool named twice once', () => {
  const facts = {
    tools: [{ name: 'web_get', operation: 'web.get', broughtBy: null, canRun: false }],
    waitsFor: null,
  };

  expect({
    everything: pickTaskChoice(undefined, facts),
    once: pickTaskChoice(['web_get', 'web.get'], facts),
  }).toStrictEqual({
    everything: { kind: 'choice', actions: null },
    once: { kind: 'choice', actions: [{ name: 'web.get', source: 'nixie' }] },
  });
});

test('it names every entry that no tool, area or trigger answers to', () => {
  const picked = pickTaskChoice(['web_get', 'web_put', 'we'], {
    tools: [{ name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true }],
    waitsFor: null,
  });

  expect(picked).toStrictEqual({ kind: 'unknown', unknown: ['web_put', 'we'] });
});
