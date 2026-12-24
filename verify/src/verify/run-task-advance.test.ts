import { expect, test } from 'bun:test';
import type { HttpClient } from '@wringer/http';
import type { z } from 'zod';
import type { controlRoutes } from './harness/control-routes.ts';
import { runTaskAdvance } from './run-task-advance.ts';

// The http client stands in for the harness's control route.
function setupTest(answer: z.input<typeof controlRoutes.advanceToTask.output>) {
  const http: HttpClient = {
    request: () => Promise.resolve({ status: 200, headers: {}, body: '', json: answer }),
  };

  return { http };
}

test('it answers the time the task was due', async () => {
  const ctx = setupTest({ dueAt: '2027-03-01T09:00:00.000Z' });

  const moved = await runTaskAdvance(ctx.http, { name: 'Tide tables' });

  expect(moved).toStrictEqual({ dueAt: '2027-03-01T09:00:00.000Z' });
});

test('it fails when no task with the name waits for a time', async () => {
  const ctx = setupTest({ dueAt: null });

  await expect(runTaskAdvance(ctx.http, { name: 'Tide tables' })).rejects.toMatchObject({
    code: 'check-failed',
  });
});
