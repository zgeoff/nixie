import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import { formatMailMatch } from './format-mail-match.ts';
import { mailMatch } from './mail-match.ts';

// A mail as the thread that waited for it hears it. Whoever sent it chose both words.
export const mailArrived = threads.messages.type({
  value: z.object({
    messageID: field.id(MESSAGE_SUBJECT_TYPE),
    from: field.outsideText(),
    subject: field.outsideText(),
  }),
  pickShownAs: () => 'mail',
  formatWords: (mail) =>
    `A mail arrived in Gmail (${String(mail.messageID)}) from:\n${mail.from}\n\nIts subject:\n${mail.subject}`,
});

export const MAIL_OFFERS = {
  'mail-arrived': {
    description:
      "A mail arrives in {{ owner.name }}'s Gmail, outside spam. Every field of match that you give has to fit, and an empty match hears every mail. The message that wakes you holds the mail's ID, its sender and its subject, and gmail_read opens the rest. A sender can be forged, so it proves nothing. A mail that came before you set this doesn't wake you, so look for one with gmail_search. A mail that you send already wakes you for its answer, so set none for that.",
    match: mailMatch,
    whileRunning: 'count',
    formatMatch: formatMailMatch,
    message: mailArrived,
  },
} as const;
