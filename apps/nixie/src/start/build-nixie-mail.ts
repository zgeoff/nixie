import { createMail } from '@heynixie/mail';
import type { MailOptions } from '@heynixie/mail';
import { createFastmailHost } from '@heynixie/mailhost-fastmail';
import { toExactOptional } from '@zgeoff/std';
import { WAKE_SETTINGS } from './constants.ts';
import type { Actors, NixieParts } from './types.ts';

const HOST_POLL_INTERVAL_MS = 30_000;

// The mail of the assistant's own mailbox, which lives at Fastmail.
export function buildNixieMail(
  actors: Pick<Actors, 'owner'>,
  parts: Pick<NixieParts, 'clock' | 'pages' | 'mail' | 'wakes'>,
  needs: Pick<MailOptions, 'isYours' | 'tagLinks' | 'scrubText'>,
) {
  const wakes = { ...WAKE_SETTINGS, ...parts.wakes };

  return createMail({
    host: createFastmailHost(
      toExactOptional({ nowMs: parts.clock.now, sessionURL: parts.mail?.sessionURL }),
    ),
    clock: parts.clock,
    isOwner: (actor) => actor.id === actors.owner.id,
    reader: parts.pages?.reader ?? null,
    tagLinks: needs.tagLinks,
    scrubText: needs.scrubText,
    isYours: needs.isYours,
    settings: {
      hostPollIntervalMs: parts.mail?.hostPollIntervalMs ?? HOST_POLL_INTERVAL_MS,
      wakeWindowMs: wakes.windowMs,
      replyExpiryMs: wakes.replyExpiryMs,
    },
  });
}
