import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickQuestionGroup } from './pick-question-group.ts';

function setupTest() {
  const names = { types: ['tasks.task'], name: () => Promise.resolve('the task') };

  return { modules: [{ name: 'tasks', subjects: names }] };
}

test.each([
  {
    name: 'the subject that a page names',
    cause: [
      { type: 'threads.thread', id: 'thread-1' },
      { type: 'tasks.task', id: 'shed' },
    ],
    expected: 'tasks.task shed',
  },
  {
    name: 'the first subject when no page names one',
    cause: [{ type: 'threads.thread', id: 'thread-1' }],
    expected: 'threads.thread thread-1',
  },
  { name: 'nothing for a question with no cause', cause: [], expected: '' },
])('it groups a question by $name', (row) => {
  const ctx = setupTest();
  const question = buildMockQuestion({ cause: row.cause });

  expect(pickQuestionGroup(ctx.modules, question)).toBe(row.expected);
});
