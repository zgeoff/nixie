import { controlRoutes } from '../harness/control-routes.ts';
import { postControl } from '../post-control.ts';
import type { CodingContext } from './types.ts';

const route = controlRoutes.updateCodingSession;

export const codingSessionAction = {
  name: 'coding-session',
  summary:
    'Say what the session named --name does next in the coding service. --add puts one there that nixie did not start. Use --add --permission-menu for a session waiting for permission. --state changes its state, with the --question it waits on or the last --reply it gave, --note writes a note of its own, and --answer answers the newest message that reached it',
  effect: 'write',
  input: route.input,
  data: route.output,
  run: (input: (typeof route.input)['_output'], ctx: CodingContext) =>
    postControl(ctx.drivers.http, route, input),
} as const;
