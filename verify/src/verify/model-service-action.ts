import type { HttpClient } from '@wringer/http';
import type { z } from 'zod';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';

const route = controlRoutes.updateModelService;

interface ActionContext {
  readonly drivers: { readonly http: HttpClient };
}

export const modelServiceAction = {
  name: 'model-service',
  summary:
    "Make the model's service refuse each request as overloaded with --state off, or answer again with --state on. A restart from `up` or `reset-data` brings it back",
  effect: 'write',
  input: route.input,
  data: route.output,
  run: (input: z.output<typeof route.input>, ctx: ActionContext) =>
    postControl(ctx.drivers.http, route, input),
} as const;
