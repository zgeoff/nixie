import { expect, test } from 'bun:test';
import { pickTaskTools } from './pick-task-tools.ts';

function setupTest() {
  return {
    pick: (grantable: readonly string[]) =>
      pickTaskTools({
        grantable,
        usable: grantable,
        triggers: ['shed.opened'],
        operations: {},
        features: [],
        surfaces: [
          { operations: [] },
          { operations: ['shed.boil', 'shed.read-heat', 'shed.stop-boil'] },
        ],
      }).map((tool) => [tool.name, tool.covers]),
  };
}

test('it lists what a surface keeps to itself as one tool, which brings the rest', () => {
  const ctx = setupTest();
  const tools = ctx.pick(['shed.boil', 'shed.read-heat', 'shed.stop-boil', 'shed.sweep']);

  expect(tools).toStrictEqual([
    ['shed_boil', ['shed.read-heat', 'shed.stop-boil']],
    ['shed_sweep', []],
  ]);
});

test('it leaves out what every task keeps, and the triggers', () => {
  const ctx = setupTest();
  const tools = ctx.pick(['tasks.send', 'tasks.end', 'tasks.list', 'shed.opened', 'shed.sweep']);

  expect(tools).toStrictEqual([
    ['tasks_list', []],
    ['shed_sweep', []],
  ]);
});

test('it brings no operation that the column of tasks leaves out', () => {
  const ctx = setupTest();
  const tools = ctx.pick(['shed.boil', 'shed.stop-boil']);

  expect(tools).toStrictEqual([['shed_boil', ['shed.stop-boil']]]);
});
