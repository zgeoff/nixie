import { expect, test } from 'bun:test';
import { toTaskStarter } from './to-task-starter.ts';

test('it gives the thread that asked for the task', () => {
  const starter = toTaskStarter({ started_by: null, started_in: 'side-chat' }, 'home');

  expect(starter).toStrictEqual({ taskID: null, threadID: 'side-chat' });
});

test('it gives the conversation for a task from before nixie kept the thread', () => {
  const starter = toTaskStarter({ started_by: 'ferries', started_in: null }, 'home');

  expect(starter).toStrictEqual({ taskID: 'ferries', threadID: 'home' });
});
