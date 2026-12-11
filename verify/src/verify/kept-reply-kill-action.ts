import type { HttpClient } from '@wringer/http';
import type { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';

interface KeptReplyKillContext {
  readonly drivers: { readonly http: HttpClient };
}

export const keptReplyKillAction = {
  name: 'script-kept-reply-kill',
  summary:
    "Queue the scripted model's answer that holds the reply --text and a clock read, and the closing reply --closing, then kill nixie once the conversation's step stores that answer. The harness starts nixie again, which ends the cut step as interrupted, and the next step sends the closing request. Needs a start with NIXIE_VERIFY_LOOP=1, which runs the conversation on the loop harness",
  effect: 'write',
  targets: ['local'],
  input: controlRoutes.addKeptReplyKill.input,
  data: controlRoutes.addKeptReplyKill.output,
  run: (input: z.output<typeof controlRoutes.addKeptReplyKill.input>, ctx: KeptReplyKillContext) =>
    postControl(ctx.drivers.http, controlRoutes.addKeptReplyKill, input),
} as const;
