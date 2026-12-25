import { expect, test } from 'bun:test';
import { buildMockWholeTask } from './build-mock-whole-task.ts';

test('it builds a whole task, with the fields a test names in place of its own', () => {
  const task = buildMockWholeTask({ brief: 'Mist the moss.' });

  expect({ brief: task.brief, name: task.name }).toStrictEqual({
    brief: 'Mist the moss.',
    name: 'Water the ferns',
  });
});
