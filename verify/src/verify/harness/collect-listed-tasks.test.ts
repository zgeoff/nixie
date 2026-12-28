import { expect, test } from 'bun:test';
import { collectListedTasks } from './collect-listed-tasks.ts';

test('it orders same-named tasks by their last run record even without a thread', () => {
  const first = { taskID: 'first', name: 'Water lilies', state: 'done' };
  const second = { ...first, taskID: 'second' };
  const run = { subject: { type: 'tasks.run', id: 'one' }, threadID: null, note: null };
  const other = { ...run, subject: { type: 'tasks.run', id: 'two' } };

  expect(
    collectListedTasks(
      [second, first],
      [
        { ...run, sequence: 1, kind: 'tasks.run-opened', threadID: 'tasks/first/once-1' },
        { ...other, sequence: 2, kind: 'tasks.run-opened', threadID: 'tasks/second' },
        { ...run, sequence: 3, kind: 'tasks.model-taken' },
        { ...run, sequence: 4, kind: 'tasks.metered' },
        { ...other, sequence: 5, kind: 'tasks.run-ended' },
        { ...run, sequence: 6, kind: 'tasks.run-ended' },
      ],
    ),
  ).toStrictEqual([
    {
      ...first,
      records: ['tasks.run-opened', 'tasks.model-taken', 'tasks.metered', 'tasks.run-ended'],
    },
    { ...second, records: ['tasks.run-opened', 'tasks.run-ended'] },
  ]);
});

test('it lists the task that changed last first, with the events of the task and of its threads', () => {
  const tasks = [
    { taskID: 'older', name: 'Tide tables', state: 'done' },
    { taskID: 'newer', name: 'Tide tables', state: 'running' },
  ];

  const events = [
    {
      sequence: 3,
      kind: 'tasks.created',
      subject: { type: 'tasks.task', id: 'older' },
      threadID: null,
      note: null,
    },
    {
      sequence: 5,
      kind: 'threads.opened',
      subject: { type: 'threads.thread', id: 'tasks/older' },
      threadID: 'tasks/older',
      note: null,
    },
    {
      sequence: 7,
      kind: 'tasks.created',
      subject: { type: 'tasks.task', id: 'newer' },
      threadID: null,
      note: null,
    },
    {
      sequence: 8,
      kind: 'agent.turn-ended',
      subject: { type: 'agent.thread', id: 'tasks/newer/once-1' },
      threadID: 'tasks/newer/once-1',
      note: null,
    },
    {
      sequence: 9,
      kind: 'agent.turn-ended',
      subject: { type: 'agent.thread', id: 'conversation' },
      threadID: 'conversation',
      note: null,
    },
  ];

  expect(collectListedTasks(tasks, events)).toStrictEqual([
    {
      taskID: 'newer',
      name: 'Tide tables',
      state: 'running',
      records: ['tasks.created', 'agent.turn-ended'],
    },
    {
      taskID: 'older',
      name: 'Tide tables',
      state: 'done',
      records: ['tasks.created', 'threads.opened'],
    },
  ]);
});
