import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';

interface GmailRequestsContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `gmail requests` command counts the requests the fake Gmail answered, and checks no value.
export const gmailRequestsCommand = {
  path: ['gmail', 'requests'],
  summary: 'Count the requests the fake Gmail answered since nixie last started',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.gmailRequests.output,
  run: (_args: Record<string, never>, ctx: GmailRequestsContext) => {
    refuseHarnessless(ctx.target, 'gmail requests');

    return postControl(ctx.drivers.http, controlRoutes.gmailRequests, {});
  },
} as const;
