import { expect, test } from 'bun:test';
import type { TaskTool } from '../types.ts';
import { pickToolReach } from './pick-tool-reach.ts';

test.each([
  {
    scenario: 'the named tool alone',
    names: ['boats_find'],
    expected: { operations: ['boats.find'], onlyUses: [] },
  },
  {
    scenario: 'what a named tool covers too',
    names: ['boats_run'],
    expected: { operations: ['boats.run', 'boats.result'], onlyUses: [] },
  },
  {
    scenario: 'every operation that shares a name, once',
    names: ['boats_message', 'boats_message'],
    expected: { operations: ['boats.message', 'boats.post'], onlyUses: [] },
  },
  {
    scenario: "a server's tool as all that servers bring, held to that tool",
    names: ['orchard_prune'],
    expected: {
      operations: ['what servers brings'],
      onlyUses: [{ type: 'servers', in: ['orchard.prune'] }],
    },
  },
  {
    scenario: 'nothing for an empty list',
    names: [],
    expected: { operations: [], onlyUses: [] },
  },
  { scenario: 'null when one name is no tool', names: ['boats_find', 'tug_hire'], expected: null },
])('it picks $scenario', (row) => {
  const own = { broughtBy: null, canRun: true };

  const offered: readonly TaskTool[] = [
    { ...own, name: 'boats_find', operation: 'boats.find' },
    { ...own, name: 'boats_run', operation: 'boats.run', covers: ['boats.result'] },
    { ...own, name: 'boats_message', operation: 'boats.message' },
    { ...own, name: 'boats_message', operation: 'boats.post' },
    { name: 'orchard_prune', operation: 'orchard.prune', broughtBy: 'servers', canRun: true },
    { name: 'orchard_fell', operation: 'orchard.fell', broughtBy: 'servers', canRun: true },
  ];

  expect(pickToolReach(row.names, offered)).toStrictEqual(row.expected);
});
