import { expect, test } from 'bun:test';
import type { WebModule } from '../modules/types.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickQuestionGroup } from './pick-question-group.ts';

function setupTest() {
  const garden: WebModule<string> = {
    name: 'garden',
    subjects: { types: ['garden.bed'], name: () => Promise.resolve('the bed') },
  };

  const conversation: WebModule<string> = {
    name: 'conversation',
    subjects: { types: ['threads.thread'], name: () => Promise.resolve(null) },
  };

  return { modules: [conversation, garden] };
}

test.each([
  {
    name: 'the subject that a page names, before the thread that works for it',
    cause: [
      { type: 'threads.thread', id: 'thread-1' },
      { type: 'garden.bed', id: 'shed' },
    ],
    expected: 'garden.bed shed',
  },
  {
    name: 'its thread when a page names nothing else',
    cause: [
      { type: 'files.file', id: 'map' },
      { type: 'threads.thread', id: 'thread-1' },
    ],
    expected: 'threads.thread thread-1',
  },
  {
    name: 'the first subject when no page names one',
    cause: [{ type: 'files.file', id: 'map' }],
    expected: 'files.file map',
  },
  { name: 'nothing for a question with no cause', cause: [], expected: '' },
])('it groups a question by $name', (row) => {
  const ctx = setupTest();
  const question = buildMockQuestion({ cause: row.cause });

  expect(pickQuestionGroup(ctx.modules, question)).toBe(row.expected);
});
