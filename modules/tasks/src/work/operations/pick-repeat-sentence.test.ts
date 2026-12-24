import { expect, test } from 'bun:test';
import { pickRepeatSentence } from './pick-repeat-sentence.ts';

test('it says nothing to a repeat that asks for no change', () => {
  expect(pickRepeatSentence([], false)).toBeNull();
});

test.each([
  { fields: ['turns'], named: 'its limit of turns' },
  { fields: ['turns', 'dollars'], named: 'its limit of turns or its dollar limit' },
  { fields: ['actions', 'model', 'skills'], named: 'its tools, its model or its skills' },
] as const)('it names $named to a repeat, and the way to change that', (row) => {
  expect(pickRepeatSentence(row.fields, false)).toBe(
    `This task was already there, and this call did not change ${row.named}. To change what a task was given, use tasks_change.`,
  );
});

test('it says that only a new task can be ongoing or not', () => {
  expect(pickRepeatSentence([], true)).toBe(
    'This task was already there, and this call did not change whether it is ongoing. To change that, stop the task with tasks_stop, then create it again.',
  );
});
