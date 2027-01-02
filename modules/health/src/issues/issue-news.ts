import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { ISSUE_SUBJECT_TYPE } from '../constants.ts';

export const issueIDField = field.id(ISSUE_SUBJECT_TYPE);

// An issue as the thread that waits for platform issues hears it. Its words are nixie's own.
export const issueNews = threads.messages.type({
  value: z.object({
    issueID: issueIDField,
    part: z.string(),
    text: z.string(),
    event: z.enum(['started', 'cleared']),
  }),
  formatWords: (news) =>
    `A platform issue ${news.event} (${news.issueID}, in ${news.part}): ${news.text}`,
});

export const ISSUE_OFFERS = {
  issue: {
    description:
      "A platform issue starts or clears: something nixie can't do until it is fixed, such as an account whose sign-in ended. Give an empty match, which hears every issue. The message that wakes you holds the issue's ID, the part of nixie it is in, what is wrong, and whether it started or cleared.",
    match: z.strictObject({}),
    message: issueNews,
    needs: 'health.read',
  },
} as const;
