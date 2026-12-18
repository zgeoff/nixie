import { expect, test } from 'bun:test';
import { collectCauseThreads } from './collect-cause-threads.ts';

test.each([
  { title: 'no subjects', cause: [], expected: [] },
  {
    title: 'only other subjects',
    cause: [{ type: 'garden.bed', id: 'bed-1' }],
    expected: [],
  },
  {
    title: 'threads among other subjects',
    cause: [
      { type: 'threads.thread', id: 'thread-starter' },
      { type: 'garden.bed', id: 'bed-1' },
      { type: 'threads.thread', id: 'thread-worker' },
    ],
    expected: ['thread-starter', 'thread-worker'],
  },
  {
    title: 'one thread named twice',
    cause: [
      { type: 'threads.thread', id: 'thread-starter' },
      { type: 'threads.thread', id: 'thread-starter' },
    ],
    expected: ['thread-starter'],
  },
] as const)('it collects the threads of a cause with $title', (row) => {
  expect(collectCauseThreads(row.cause)).toStrictEqual(row.expected);
});
