import { expect, test } from 'bun:test';
import { pickUndoState } from './pick-undo-state.ts';

test.each([
  {
    name: 'available while the change is the newest',
    changes: [
      { change_id: 'a', seq: 1, undoes: null },
      { change_id: 'b', seq: 2, undoes: null },
    ],
    changeID: 'b',
    state: 'available',
  },
  {
    name: 'changed-since once a later change follows',
    changes: [
      { change_id: 'a', seq: 1, undoes: null },
      { change_id: 'b', seq: 2, undoes: null },
    ],
    changeID: 'a',
    state: 'changed-since',
  },
  {
    name: 'undone once a change names it, even when the undo is the newest',
    changes: [
      { change_id: 'a', seq: 1, undoes: null },
      { change_id: 'b', seq: 2, undoes: 'a' },
    ],
    changeID: 'a',
    state: 'undone',
  },
])('it reads a notice as $name', (row) => {
  expect(pickUndoState(row.changeID, row.changes)).toBe(row.state);
});
