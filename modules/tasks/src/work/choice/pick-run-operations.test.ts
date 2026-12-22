import { expect, test } from 'bun:test';
import { pickRunOperations } from './pick-run-operations.ts';

test('it keeps what the context of a task runs, beside its choice', () => {
  const picked = pickRunOperations(
    { actions: ['web.get'], isOngoing: false, kept: ['memory.context'] },
    ['web.get', 'notebook.read', 'memory.context'],
  );

  expect(picked).toStrictEqual(['web.get', 'memory.context']);
});

test.each([
  {
    title: 'everything but its own end to a one-off that was given everything',
    actions: null,
    isOngoing: false,
    picked: ['web.get', 'notebook.read', 'time.now', 'tasks.send', 'kernel.withdraw'],
  },
  {
    title: "a one-off's choice with time's and tasks' own",
    actions: ['web.get'],
    isOngoing: false,
    picked: ['web.get', 'time.now', 'tasks.send', 'kernel.withdraw'],
  },
  {
    title: 'its own end to an ongoing task',
    actions: ['notebook'],
    isOngoing: true,
    picked: ['notebook.read', 'time.now', 'tasks.send', 'tasks.end', 'kernel.withdraw'],
  },
  {
    title: "only time's and tasks' own to one that was given nothing",
    actions: [],
    isOngoing: false,
    picked: ['time.now', 'tasks.send', 'kernel.withdraw'],
  },
])('it gives $title', (row) => {
  const picked = pickRunOperations({ actions: row.actions, isOngoing: row.isOngoing }, [
    'web.get',
    'notebook.read',
    'time.now',
    'tasks.send',
    'tasks.end',
    'kernel.withdraw',
  ]);

  expect(picked).toStrictEqual([...row.picked]);
});
