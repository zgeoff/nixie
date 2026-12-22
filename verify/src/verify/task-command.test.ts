import { expect, test } from 'bun:test';
import type { HttpClient } from '@wringer/http';
import { taskCommand } from './task-command.ts';

// The http client stands in for the harness's control routes, which list the task that changed
// last first.
function setupTest() {
  const listed = {
    tasks: [
      { taskID: 'newer', name: 'Tide tables', state: 'waiting', records: ['tasks.created'] },
      { taskID: 'other', name: 'Bird log', state: 'waiting', records: ['tasks.created'] },
      { taskID: 'older', name: 'Tide tables', state: 'done', records: ['tasks.finished'] },
    ],
  };

  const http: HttpClient = {
    request: () => Promise.resolve({ status: 200, headers: {}, body: '', json: listed }),
  };

  return { ctx: { target: 'local', drivers: { http } } };
}

test('it reads the task with the name that changed last when another task shares it', async () => {
  const ctx = setupTest();

  const read = await taskCommand.run({ name: 'Tide tables' }, ctx.ctx);

  expect(read.task).toMatchObject({ taskID: 'newer', state: 'waiting' });
});

test('it reads no task when none has the name', async () => {
  const ctx = setupTest();

  const read = await taskCommand.run({ name: 'Garden plan' }, ctx.ctx);

  expect(read).toStrictEqual({ tasks: [], task: null });
});
