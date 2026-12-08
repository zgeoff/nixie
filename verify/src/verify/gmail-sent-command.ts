import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { pickGmailSentRefusal } from './pick-gmail-sent-refusal';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';
import { throwRefusal } from './throw-refusal';

const argsSchema = z.strictObject({
  count: z.int().nonnegative().optional(),
  to: z.string().min(1).optional(),
  subject: z.string().min(1).optional(),
  text: z.string().min(1).optional(),
  html: z.enum(['with', 'without']).optional(),
});

interface GmailSentContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `gmail sent` command reads the mails that the fake Gmail took through its send call, and fails
// with `check-failed` when their count, or the address, subject, text or HTML part of the last one,
// differs from the expected ones. With no --count, it checks only the last mail.
export const gmailSentCommand = {
  path: ['gmail', 'sent'],
  summary:
    'Check that the last mail the fake Gmail sent went to --to, has the --subject and --text, and has an HTML part when --html is `with` and none when it is `without`, and, with --count, that it sent that many mails since the test build started',
  effect: 'read',
  args: argsSchema,
  data: controlRoutes.gmailSent.output,
  run: async (args: z.output<typeof argsSchema>, ctx: GmailSentContext) => {
    refuseHarnessless(ctx.target, 'gmail sent');

    const read = await postControl(ctx.drivers.http, controlRoutes.gmailSent, {});

    throwRefusal(
      pickGmailSentRefusal(read.sent, {
        ...args,
        hasHTML: args.html === undefined ? undefined : args.html === 'with',
      }),
      read,
    );

    return read;
  },
} as const;
