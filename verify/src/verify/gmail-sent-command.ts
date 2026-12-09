import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';

interface GmailSentContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `gmail sent` command lists the mails the fake Gmail took through its send call. It checks no
// value: an agent finds the mail its check sent in the list.
export const gmailSentCommand = {
  path: ['gmail', 'sent'],
  summary:
    'List each mail the fake Gmail sent since the test build started, oldest first, with its address, subject, text and whether it has an HTML part',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.gmailSent.output,
  run: (_args: Record<string, never>, ctx: GmailSentContext) => {
    refuseHarnessless(ctx.target, 'gmail sent');

    return postControl(ctx.drivers.http, controlRoutes.gmailSent, {});
  },
} as const;
