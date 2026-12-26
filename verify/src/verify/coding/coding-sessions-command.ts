import { z } from 'zod';
import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';
import type { CodingContext } from './types.ts';

export const codingSessionsCommand = {
  path: ['coding', 'sessions'],
  summary:
    'List the sessions in the coding service, each with its state and every text that nixie sent it',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.codingSessions.output,
  run: (_args: unknown, ctx: CodingContext) =>
    postControl(ctx.drivers.http, controlRoutes.codingSessions, {}),
} as const;
