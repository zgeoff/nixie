import { expect, test } from 'bun:test';
import { pickTaskChoice } from './pick-task-choice.ts';

test.each([
  { title: 'everything', asked: undefined, actions: null },
  { title: 'a tool by its name', asked: ['notebook_read'], actions: ['notebook.read'] },
  { title: 'a tool by its operation', asked: ['notebook.read'], actions: ['notebook.read'] },
  { title: 'an area', asked: ['notebook'], actions: ['notebook'] },
  { title: 'the trigger it waits for', asked: ['mail.arrived'], actions: ['mail.arrived'] },
  { title: 'one tool named twice', asked: ['web_get', 'web.get'], actions: ['web.get'] },
])('it gives a task $title', (row) => {
  const picked = pickTaskChoice(row.asked, {
    tools: [
      { name: 'notebook_read', operation: 'notebook.read' },
      { name: 'web_get', operation: 'web.get' },
    ],
    waitsFor: 'mail.arrived',
  });

  expect(picked).toStrictEqual({ kind: 'choice', actions: row.actions });
});

test('it names every entry that no tool, area or trigger answers to', () => {
  const picked = pickTaskChoice(['web_get', 'web_put', 'note'], {
    tools: [
      { name: 'web_get', operation: 'web.get' },
      { name: 'notebook_read', operation: 'notebook.read' },
    ],
    waitsFor: null,
  });

  expect(picked).toStrictEqual({ kind: 'unknown', unknown: ['web_put', 'note'] });
});
