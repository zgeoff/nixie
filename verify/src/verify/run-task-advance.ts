import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import type { z } from 'zod';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';

const route = controlRoutes.advanceToTask;

export async function runTaskAdvance(
  http: HttpClient,
  input: z.input<typeof route.input>,
): Promise<z.output<typeof route.output>> {
  const moved = await postControl(http, route, input);

  if (moved.dueAt === null) {
    throw new WringerError('check-failed', {
      message: `no task named "${input.name}" waits for a time`,
      hint: "Read the task's state with `task --name`.",
    });
  }

  return moved;
}
