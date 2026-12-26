import { expect, test } from 'bun:test';
import { pickRunOperations } from './pick-run-operations.ts';

test('it keeps what the context of a task runs, beside its choice', () => {
  const picked = pickRunOperations(
    { names: ['web.get'], without: [], isOngoing: false, kept: ['memory.context'] },
    ['web.get', 'notebook.read', 'memory.context'],
  );

  expect(picked).toStrictEqual(['web.get', 'memory.context']);
});

test('it leaves out what a task with no list lacks by another setting', () => {
  const picked = pickRunOperations({ names: null, without: ['memory.recall'], isOngoing: false }, [
    'web.get',
    'memory.recall',
  ]);

  expect(picked).toStrictEqual(['web.get']);
});

test.each([
  {
    title: 'everything but its own end to a one-off that was given everything',
    actions: null,
    isOngoing: false,
    picked: [
      'web.get',
      'notebook.read',
      'time.now',
      'tasks.send',
      'kernel.withdraw',
      'agent.read-results',
    ],
  },
  {
    title: "a one-off's choice with time's and tasks' own",
    actions: ['web.get'],
    isOngoing: false,
    picked: ['web.get', 'time.now', 'tasks.send', 'kernel.withdraw', 'agent.read-results'],
  },
  {
    title: 'the tools that act on other tasks to a one-off that names them',
    actions: ['tasks.create', 'tasks.stop'],
    isOngoing: false,
    picked: [
      'time.now',
      'tasks.create',
      'tasks.send',
      'tasks.stop',
      'kernel.withdraw',
      'agent.read-results',
    ],
  },
  {
    title: 'its own end to an ongoing task',
    actions: ['notebook'],
    isOngoing: true,
    picked: [
      'notebook.read',
      'time.now',
      'tasks.send',
      'tasks.end',
      'kernel.withdraw',
      'agent.read-results',
    ],
  },
  {
    title: "only time's and tasks' own to one that was given nothing",
    actions: [],
    isOngoing: false,
    picked: ['time.now', 'tasks.send', 'kernel.withdraw', 'agent.read-results'],
  },
])('it gives $title', (row) => {
  const picked = pickRunOperations(
    { names: row.actions, without: [], isOngoing: row.isOngoing, kept: ['time'] },
    [
      'web.get',
      'notebook.read',
      'time.now',
      'tasks.create',
      'tasks.send',
      'tasks.stop',
      'tasks.end',
      'kernel.withdraw',
      'agent.read-results',
    ],
  );

  expect(picked).toStrictEqual([...row.picked]);
});
