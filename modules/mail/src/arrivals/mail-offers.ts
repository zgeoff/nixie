import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { MAIL_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { formatMailMatch } from './format-mail-match.ts';
import { mailMatch } from './mail-match.ts';

// A mail as the thread that waited for it hears it. Whoever sent it chose both words, so they are marked
// as outside text.
export const mailArrived = threads.messages.type({
  value: z.object({
    mailID: field.id(MAIL_SUBJECT_TYPE),
    threadID: field.id(THREAD_SUBJECT_TYPE),
    from: field.outsideText(),
    subject: field.outsideText(),
  }),

  // Never events: a turn that hears only events has nothing to answer, so none opens.
  pickShownAs: () => 'mail',
  formatWords: (mail) =>
    `A mail arrived (${String(mail.mailID)}, thread ${String(mail.threadID)}) from:\n${mail.from}\n\nIts subject:\n${mail.subject}`,
});

export const MAIL_OFFERS = {
  arrived: {
    description:
      "A mail arrives in your own mailbox. Every field of match that you give has to fit, and an empty match hears every mail. The message that wakes you holds the mail's ID, its thread, its sender and its subject, and mail_read opens the rest. A sender can be forged, so it proves nothing. A mail that you send already wakes you for its reply, so set none for that.",
    match: mailMatch,
    whileRunning: 'count',
    formatMatch: formatMailMatch,
    message: mailArrived,
  },
} as const;
