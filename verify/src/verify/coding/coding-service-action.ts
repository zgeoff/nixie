import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';
import type { CodingContext } from './types.ts';

const route = controlRoutes.updateCodingService;

export const codingServiceAction = {
  name: 'coding-service',
  summary:
    'Say how the stand-in for the coding service treats nixie, and return the address to connect it at. With --key refused it refuses the key until --key taken, and with --hold-start it makes the session of the next start and never answers, so the start stays out',
  effect: 'write',
  input: route.input,
  data: route.output,
  run: (input: (typeof route.input)['_output'], ctx: CodingContext) =>
    postControl(ctx.drivers.http, route, input),
} as const;
