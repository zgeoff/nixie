import { expect, test } from 'bun:test';
import { pickTaskMove } from './pick-task-move.ts';

test.each([
  {
    title: 'moves to the next time of the task',
    tasks: [
      { name: 'Bird log', state: 'waiting', nextAtMs: 40_000, createdAtMs: 9000 },
      { name: 'Tide tables', state: 'waiting', nextAtMs: 60_000, createdAtMs: 1000 },
    ],
    move: { dueAtMs: 60_000, skipMs: 50_000 },
  },
  {
    title: 'takes the newest of two tasks with the name',
    tasks: [
      { name: 'Tide tables', state: 'waiting', nextAtMs: 60_000, createdAtMs: 1000 },
      { name: 'Tide tables', state: 'waiting', nextAtMs: 80_000, createdAtMs: 2000 },
    ],
    move: { dueAtMs: 80_000, skipMs: 70_000 },
  },
  {
    title: 'moves nothing for a time that has come',
    tasks: [{ name: 'Tide tables', state: 'waiting', nextAtMs: 5000, createdAtMs: 1000 }],
    move: { dueAtMs: 5000, skipMs: 0 },
  },
  {
    title: 'finds no move for a task that waits for no time',
    tasks: [{ name: 'Tide tables', state: 'waiting', nextAtMs: null, createdAtMs: 1000 }],
    move: null,
  },
  {
    title: 'finds no move for a task that still works',
    tasks: [{ name: 'Tide tables', state: 'running', nextAtMs: 60_000, createdAtMs: 1000 }],
    move: null,
  },
])('it $title', (row) => {
  expect(pickTaskMove(row.tasks, 'Tide tables', 10_000)).toStrictEqual(row.move);
});
