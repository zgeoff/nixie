import { z } from 'zod';
import { readProdMail } from './read-prod-mail.ts';
import { refuseOffProd } from './refuse-off-prod.ts';
import type { Env } from './types.ts';

const argsSchema = z.strictObject({
  since: z.iso.datetime().describe('when the check mail went, such as 2027-03-09T04:30:00Z'),
});

interface MailContext {
  readonly target: string;
}

export function buildProdMailCommand(env: Env) {
  return {
    path: ['prod', 'mail'],
    summary:
      "Check the mailbox's last logged health and logged failures since the check mail. This cannot confirm a fresh poll or delivery.",
    effect: 'read',
    args: argsSchema,
    data: z.strictObject({ health: z.string().nullable(), failedReads: z.int().nonnegative() }),
    run: (args: z.output<typeof argsSchema>, ctx: MailContext) => {
      refuseOffProd(ctx.target, 'prod mail');

      return readProdMail(env, Date.parse(args.since));
    },
  } as const;
}
