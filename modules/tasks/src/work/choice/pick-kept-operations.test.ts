import { expect, test } from 'bun:test';
import type { TaskAction } from '../types.ts';
import { pickKeptOperations } from './pick-kept-operations.ts';

function setupTest() {
  const tools = [
    {
      name: 'shed_boil',
      operation: 'shed.boil',
      covers: ['shed.stop-boil'],
      broughtBy: null,
      canRun: false,
    },
    { name: 'tasks_stop', operation: 'tasks.stop', broughtBy: null, canRun: true },
  ];

  return { tools };
}

test('it keeps a tool that is away, with what comes with those that are there', () => {
  const ctx = setupTest();

  const actions: readonly TaskAction[] = [
    { name: 'shed.boil', source: 'nixie' },
    { name: 'garden.dig', source: 'server' },
    { name: 'mail.arrived', source: 'trigger' },
  ];

  const operations = pickKeptOperations(ctx.tools, actions, {
    names: actions.map((action) => action.name),
    without: [],
  });

  expect(operations).toStrictEqual(['shed.boil', 'garden.dig', 'shed.stop-boil']);
});

test('it keeps every tool but those that a list has to name for a task with no list', () => {
  const ctx = setupTest();
  const operations = pickKeptOperations(ctx.tools, null, { names: null, without: [] });

  expect(operations).toStrictEqual(['shed.boil', 'shed.stop-boil']);
});
