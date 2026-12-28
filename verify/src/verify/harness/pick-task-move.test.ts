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
  const tasks = row.tasks.map((task, index) => ({ ...task, taskID: String(index) }));

  expect(pickTaskMove(tasks, 'Tide tables', 10_000, [])).toStrictEqual(row.move);
});

test('it advances to the older same-named task when its run changed last', () => {
  const tasks = [
    { taskID: 'newer', name: 'Tide tables', state: 'waiting', nextAtMs: 80_000, createdAtMs: 2000 },
    { taskID: 'older', name: 'Tide tables', state: 'waiting', nextAtMs: 60_000, createdAtMs: 1000 },
  ];

  const events = [
    {
      sequence: 2,
      kind: 'tasks.created',
      subject: { type: 'tasks.task', id: 'newer' },
      threadID: null,
      note: null,
    },
    {
      sequence: 3,
      kind: 'tasks.run-opened',
      subject: { type: 'tasks.run', id: 'run' },
      threadID: 'tasks/older',
      note: null,
    },
  ];

  expect(pickTaskMove(tasks, 'Tide tables', 10_000, events)).toStrictEqual({
    dueAtMs: 60_000,
    skipMs: 50_000,
  });
});
