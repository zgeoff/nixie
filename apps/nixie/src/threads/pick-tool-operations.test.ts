import { expect, test } from 'bun:test';
import { pickToolOperations } from './pick-tool-operations.ts';

test.each([
  {
    scenario: 'the named tool alone',
    names: ['boats_find'],
    expected: ['boats.find'],
  },
  {
    scenario: 'what a named tool covers too',
    names: ['boats_run'],
    expected: ['boats.run', 'boats.result'],
  },
  {
    scenario: 'every operation that shares a name, once',
    names: ['boats_message', 'boats_message'],
    expected: ['boats.message', 'boats.post'],
  },
  { scenario: 'nothing for an empty list', names: [], expected: [] },
  { scenario: 'null when one name is no tool', names: ['boats_find', 'tug_hire'], expected: null },
])('it picks $scenario', (row) => {
  const offered = [
    { name: 'boats_find', operation: 'boats.find' },
    { name: 'boats_run', operation: 'boats.run', covers: ['boats.result'] },
    { name: 'boats_message', operation: 'boats.message' },
    { name: 'boats_message', operation: 'boats.post' },
  ];

  expect(pickToolOperations(row.names, offered)).toStrictEqual(row.expected);
});
