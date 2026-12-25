import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { pickAskingThreadID } from './pick-asking-thread-id.ts';

test.each([
  ['null for a question that no thread asked', [{ type: 'garden.bed', id: 'bed-1' }], null],
  [
    'the thread among the other steps',
    [
      { type: 'threads.message', id: 'message-1' },
      { type: 'threads.thread', id: 'thread-1' },
      { type: 'garden.bed', id: 'bed-1' },
    ],
    'thread-1',
  ],
  [
    'the last thread for a question that a script asked on a thread of its own',
    [
      { type: 'threads.thread', id: 'script-thread' },
      { type: 'threads.thread', id: 'thread-1' },
    ],
    'thread-1',
  ],
])('it picks %s', (_name, cause, expected) => {
  expect(pickAskingThreadID(buildMockQuestion({ cause }))).toBe(expected);
});
