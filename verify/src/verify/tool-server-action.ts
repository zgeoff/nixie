import type { HttpClient } from '@wringer/http';
import type { z } from 'zod';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';

const route = controlRoutes.toolServer;

interface ToolServerContext {
  readonly drivers: { readonly http: HttpClient };
}

export const toolServerAction = {
  name: 'tool-server',
  summary:
    'Give the address of the stand-in tool server, which a new store is signed in to as greenhouse. --state off makes it refuse every request, --state changed lists other tools, and --state on brings back the first ones. nixie lists the tools again when work starts more than a minute after the last list, so move the clock with `advance-clock`, then send a message. A local run also gives the widget status URL and, with Docker code enabled, the private HTTP tool server URL',
  effect: 'write',
  input: route.input,
  data: route.output,
  run: (input: z.output<typeof route.input>, ctx: ToolServerContext) =>
    postControl(ctx.drivers.http, route, input),
} as const;
