import { join } from 'node:path';
import { WringerError } from '@wringer/core';
import { $ } from 'bun';
import { z } from 'zod';

const entryPath = join(import.meta.dir, 'print-mailbox-round-trip.ts');

const roundTripSchema = z.strictObject({
  address: z.string(),
  subject: z.string(),
  messageID: z.string(),
  sentAt: z.string(),
  sentHostMessageID: z.string(),
  receivedAt: z.string(),
  receivedAfterMs: z.int().nonnegative(),
});

const outcomeSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), data: roundTripSchema }),
  z.strictObject({ ok: z.literal(false), message: z.string() }),
]);

// It changes the real mailbox and no nixie data, so it runs from any read-write target; production
// nixie stores the check mail when it next reads the inbox.
export const mailboxRoundTripCommand = {
  path: ['mailbox', 'round-trip'],
  summary:
    "Send one check mail from the real mailbox to itself through nixie's Fastmail host, and wait for it in Sent and then in the inbox; needs NIXIE_FASTMAIL_ADDRESS and NIXIE_FASTMAIL_TOKEN",
  effect: 'write',
  args: z.strictObject({}),
  data: roundTripSchema,
  run: async () => {
    const address = process.env['NIXIE_FASTMAIL_ADDRESS'];
    const token = process.env['NIXIE_FASTMAIL_TOKEN'];

    if (address === undefined || address === '' || token === undefined || token === '') {
      throw new WringerError('environment', {
        message: 'The mailbox round trip needs NIXIE_FASTMAIL_ADDRESS and NIXIE_FASTMAIL_TOKEN.',
        hint: 'Set NIXIE_FASTMAIL_ADDRESS to the mailbox and NIXIE_FASTMAIL_TOKEN from the vault, as the mail map says.',
      });
    }

    const ran = await $`${process.execPath} --define NIXIE_TEST_BUILD=false ${entryPath}`
      .env({ ...process.env, NIXIE_FASTMAIL_ADDRESS: address, NIXIE_FASTMAIL_TOKEN: token })
      .quiet()
      .nothrow();

    const outcome = outcomeSchema.safeParse(parseLastLine(ran.stdout.toString()));

    if (!outcome.success) {
      throw new WringerError('check-failed', {
        message: `the round trip exited ${String(ran.exitCode)} with no result`,
      });
    }

    if (!outcome.data.ok) {
      throw new WringerError('check-failed', { message: outcome.data.message });
    }

    return outcome.data.data;
  },
} as const;

function parseLastLine(text: string): unknown {
  try {
    return JSON.parse(text.trim().split('\n').at(-1) ?? '');
  } catch {
    return null;
  }
}
