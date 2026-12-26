import { expect, test } from 'bun:test';
import { findAskingThread } from './find-asking-thread.ts';

test.each([
  {
    name: 'the thread that acts',
    cause: [
      { type: 'threads.thread', id: 'home' },
      { type: 'garden.season', id: 'spring' },
    ],
    asking: 'home',
  },
  {
    name: 'the thread that started a script',
    cause: [
      { type: 'threads.thread', id: 'script-1' },
      { type: 'threads.thread', id: 'home' },
      { type: 'garden.script', id: 'script-1' },
    ],
    asking: 'home',
  },
  { name: 'nobody for the user', cause: [{ type: 'garden.bed', id: 'bed-1' }], asking: null },
])('it finds $name', (row) => {
  expect(findAskingThread(row.cause)).toBe(row.asking);
});
