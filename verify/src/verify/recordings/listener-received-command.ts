import { z } from 'zod';
import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';
import type { ListenerContext } from './types.ts';

export const listenerReceivedCommand = {
  path: ['listener', 'received'],
  summary:
    'List the questions about recordings that reached the stand-in for the service that listens, each with the part it named and how many bytes it heard',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.listenerReceived.output,
  run: (_args: unknown, ctx: ListenerContext) =>
    postControl(ctx.drivers.http, controlRoutes.listenerReceived, {}),
} as const;
