import { expect, test } from 'bun:test';
import { findOwningThread } from './find-owning-thread.ts';

test.each([
  { name: 'no thread', cause: [{ type: 'notes.note', id: 'n1' }], owner: null },
  { name: 'one thread', cause: [{ type: 'agent.thread', id: 'home' }], owner: 'home' },
  {
    name: 'the conversation, then a task',
    cause: [
      { type: 'agent.thread', id: 'home' },
      { type: 'tasks.run', id: 'r1' },
      { type: 'agent.thread', id: 'task' },
    ],
    owner: 'task',
  },
])('it gives what an action makes in a cause with $name to $owner', (row) => {
  expect(findOwningThread(row.cause, 'agent.thread')).toBe(row.owner);
});
