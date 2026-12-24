import { expect, test } from 'bun:test';
import { pickUndoState } from './pick-undo-state.ts';

test.each([
  {
    title: 'the latest change of an open task',
    kind: 'changed',
    is: 0,
    latest: 'a',
    state: 'open',
    undo: 'available',
  },
  {
    title: 'a new task that is open',
    kind: 'scheduled',
    is: 0,
    latest: 'a',
    state: 'open',
    undo: 'available',
  },
  {
    title: 'the stop of a stopped task',
    kind: 'removed',
    is: 0,
    latest: 'a',
    state: 'stopped',
    undo: 'available',
  },
  {
    title: 'a change that was undone',
    kind: 'changed',
    is: 1,
    latest: 'b',
    state: 'open',
    undo: 'undone',
  },
  {
    title: 'an earlier change',
    kind: 'changed',
    is: 0,
    latest: 'b',
    state: 'open',
    undo: 'changed-since',
  },
  {
    title: 'a new task that ended by itself',
    kind: 'scheduled',
    is: 0,
    latest: 'a',
    state: 'done',
    undo: 'changed-since',
  },
  {
    title: 'the stop of a task that is back',
    kind: 'removed',
    is: 0,
    latest: 'a',
    state: 'open',
    undo: 'changed-since',
  },
] as const)('it reads $title as $undo', (row) => {
  const change = { change_id: 'a', kind: row.kind, is_undone: row.is };

  expect(pickUndoState(change, row.latest, row.state)).toBe(row.undo);
});
