import { createMail } from '@heynixie/mail';
import type { MailOptions } from '@heynixie/mail';
import { createFastmailHost } from '@heynixie/mailhost-fastmail';
import type { Actors, NixieParts } from './types.ts';

const POLL_EVERY_MS = 30_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// The mail of the assistant's own mailbox, which lives at Fastmail. Nothing in the distribution opens a
// link by an ID, so a mail shows the address of each link.
export function buildNixieMail(
  actors: Pick<Actors, 'owner'>,
  parts: Pick<NixieParts, 'clock' | 'pages'>,
  isYours: MailOptions['isYours'],
) {
  return createMail({
    host: createFastmailHost({ nowMs: parts.clock.now }),
    clock: parts.clock,
    userID: actors.owner.id,
    reader: parts.pages?.reader ?? null,
    tagLinks: null,
    isYours,
    pollEveryMs: POLL_EVERY_MS,
    replyWindowMs: 15 * MINUTE_MS,
    replyWakeMs: 7 * DAY_MS,

    // How long after your yes a mail may still go.
    sendWithinMs: DAY_MS,
  });
}
