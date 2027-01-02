import { expect, test } from 'bun:test';
import { findOwningThread } from './find-owning-thread.ts';

test.each([
  { name: 'no thread', cause: [{ type: 'notes.note', id: 'n1' }], owner: null },
  { name: 'one thread', cause: [{ type: 'agent.thread', id: 'home' }], owner: 'home' },
  {
    name: 'one thread, then another',
    cause: [
      { type: 'agent.thread', id: 'home' },
      { type: 'garden.round', id: 'r1' },
      { type: 'agent.thread', id: 'pond' },
    ],
    owner: 'pond',
  },
])('it gives what an action makes in a cause with $name to $owner', (row) => {
  expect(findOwningThread(row.cause, 'agent.thread')).toBe(row.owner);
});
