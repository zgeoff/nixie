import { z } from 'zod';
import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';
import type { CodingContext } from './types.ts';

export const codingSessionsCommand = {
  path: ['coding', 'sessions'],
  summary:
    'List the sessions in the coding service with their states, the text nixie sent, and the menu choices it requested',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.codingSessions.output,
  run: (_args: unknown, ctx: CodingContext) =>
    postControl(ctx.drivers.http, controlRoutes.codingSessions, {}),
} as const;
