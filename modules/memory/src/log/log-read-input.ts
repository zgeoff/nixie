import { uniqueItems, wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';
import { utcTimePattern } from '../utils/time/utc-time-pattern';
import { defaultLimit, logIncludeNames } from './constants';

const includeSchema = uniqueItems(
  z.array(z.enum(logIncludeNames)).min(1).max(logIncludeNames.length),
)
  .exactOptional()
  .describe(
    "The kinds of entry to read: owner for {{ owner.name }}'s messages, assistant for " +
      'your replies, tools for tool results, each with the callEventID of its call, and ' +
      'tasks for task messages. Use calls alone on the conversation to find completed calls by date. Leave it out for owner and assistant.',
  );

// The input of log.read.
export const logReadInput = z.strictObject({
  from: z
    .string()
    .regex(new RegExp(utcTimePattern, 'u'))
    .exactOptional()
    .describe(
      'The UTC date or time to read from, such as 2026-10-12 or 2026-10-12T09:30Z. ' +
        'Leave it out to read from the start.',
    ),
  to: z
    .string()
    .regex(new RegExp(utcTimePattern, 'u'))
    .exactOptional()
    .describe(
      'The UTC date or time to read up to, without it, such as 2026-10-13. Leave it out for no end.',
    ),
  query: z
    .string()
    .max(200)
    .exactOptional()
    .describe(
      'Words every entry must hold, such as "birthday cake". Use it when you know words ' +
        'the entry holds. Pass query or about, not both.',
    ),
  about: z
    .string()
    .max(500)
    .exactOptional()
    .describe(
      'What you are looking for, in your own words, such as "when we talked about ' +
        'moving to a new flat". Use it when you don\'t know the exact words, because a ' +
        'match needs none of them. It reads messages and replies only, so leave tools and ' +
        'tasks out of include. Pass query or about, not both.',
    ),
  after: z
    .string()
    .regex(/^(?:[0-9]{1,15}|t[0-9]{1,15}|w[0-9]{1,15}|m[0-9]{1,15}_[0-9]{1,15})$/u)
    .exactOptional()
    .describe(
      "The page before's next value, to read the page after it, with the same other " +
        'fields. Leave it out for the first page.',
    ),
  include: includeSchema,
  order: z
    .literal('newest')
    .exactOptional()
    .describe(
      'For a plain read, start with the latest entries. Omit for oldest first. Leave out for a search or single record.',
    ),
  limit: wholeNumber()
    .min(1)
    .max(50)
    .exactOptional()
    .describe(
      `The most entries a page holds, from 1 to 50. Leave it out for ${String(defaultLimit)}. A page that would ` +
        'pass the size limit holds fewer, with a next cursor.',
    ),
  thread: z
    .string()
    .min(1)
    .max(100)
    .exactOptional()
    .describe(
      "The thread to read: a task or call thread's short ID, or conversation for " +
        "the conversation's thread. Leave it out to read your own thread. Never pass it " +
        'with record, which opens an entry from any thread.',
    ),
  record: z
    .string()
    .regex(/^#?[1-9][0-9]{0,14}$/u)
    .exactOptional()
    .describe(
      'The eventID of one entry to read whole, such as 4182. Pass only after beside it, ' +
        "to read the entry's next page.",
    ),
});
