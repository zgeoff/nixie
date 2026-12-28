import type { HttpClient } from '@wringer/http';
import type { z } from 'zod';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';

const route = controlRoutes.updateSpeechService;

interface SpeechServiceContext {
  readonly drivers: { readonly http: HttpClient };
}

export const speechServiceAction = {
  name: 'speech-service',
  summary:
    'Drop the speech service with --state off, which a call then waits for, or bring it back with --state on. A restart from `up` or `reset-data` brings it back too. Only `local` has the stand-in',
  effect: 'write',
  input: route.input,
  data: route.output,
  run: (input: z.output<typeof route.input>, ctx: SpeechServiceContext) =>
    postControl(ctx.drivers.http, route, input),
} as const;
