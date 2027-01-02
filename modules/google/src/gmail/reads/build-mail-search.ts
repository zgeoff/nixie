import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
import { accountIDInput } from '../../sends/account-id-input.ts';
import { buildGoogleRead } from '../../sends/build-google-read.ts';
import type { ReadDeps } from '../../sends/build-google-read.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import type { Gmail } from '../../wire/gmail/create-gmail.ts';
import type { GmailMessage } from '../../wire/gmail/parse-gmail-message.ts';
import { GoogleAnswerError } from '../../wire/google-answer-error.ts';
import { toShown } from '../../words/to-shown.ts';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { buildMailFacts } from '../mail/build-mail-facts.ts';
import { writeSeenMail } from '../mail/write-seen-mail.ts';

const searchInput = z.strictObject({
  query: z
    .string()
    .min(1)
    .max(1000)
    .describe(
      'A search as in the Gmail search box, such as "from:sam@example.org newer_than:7d" or "subject:invoice is:unread".',
    ),
  limit: z
    .int()
    .min(1)
    .max(50)
    .exactOptional()
    .describe('The most messages to return, from 1 to 50. Leave it out for 20.'),
  after: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'The next value of the page before, to read the page after it. Give the accountID of that page too. Leave it out for the first page.',
    ),
  accountID: accountIDInput,
});

const foundMessage = z.object({
  messageID: field.id(MESSAGE_SUBJECT_TYPE),
  threadID: field.id(THREAD_SUBJECT_TYPE),
  from: field.outsideText(),
  to: z.array(field.outsideText()),
  cc: z.array(field.outsideText()),
  subject: field.outsideText(),
  atMs: field.time(),
  snippet: field.outsideText(),
  labels: z.array(field.outsideText()),
  isUnread: z.boolean(),
  hasAttachments: z.boolean(),
});

const searchOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  messages: z.array(foundMessage),
  next: field.outsideText().nullable(),
});

interface FoundMail {
  readonly messages: readonly GmailMessage[];
  readonly labelNames: ReadonlyMap<string, string>;
  readonly next: string | null;
}

const USUAL_LIMIT = 20;

// The most people of each header that a result lists.
const MOST_PEOPLE = 50;

export function buildMailSearch(deps: ReadDeps) {
  return buildGoogleRead<z.output<typeof searchInput>, z.output<typeof searchOutput>, FoundMail>(
    deps,
    {
      toolName: 'gmail_search',
      description:
        "Searches {{ owner.name }}'s Gmail, and returns each message with its ID, thread, people, subject, time, snippet and labels, the newest first. Use it to find a mail, then open it with gmail_read. hasAttachments is a guess that can miss one, so open the mail to be sure. When next is not null, more messages are left, and after takes it.",
      input: searchInput,
      output: searchOutput,
      permission: 'gmail',
      contacts: [GMAIL_ORIGIN],
      describe: () => ({ sentence: 'Search Gmail', fields: [] }),
      read: async (asked, line) => {
        const input = asked.input;
        const gmail = createGmail(deps.callAccount, line, line.accountID);

        const list = await gmail.readList({
          query: input.query,
          limit: input.limit ?? USUAL_LIMIT,
          pageToken: input.after,
        });

        const labels = await gmail.readLabels();
        const messages = await readMessages(gmail, list.ids);

        return {
          messages,
          labelNames: new Map([...labels].map((label) => [label.id, label.name])),
          next: list.next,
        };
      },
      record: async (tx, asked, found) => {
        const messages: z.output<typeof foundMessage>[] = [];

        for (const message of found.messages) {
          const facts = buildMailFacts(message);

          const ids = await writeSeenMail(tx, {
            accountID: asked.accountID,
            googleID: message.id,
            facts,
          });

          messages.push({
            ...ids,
            from: toShown(facts.from),
            to: facts.to.slice(0, MOST_PEOPLE).map((address) => toShown(address)),
            cc: facts.cc.slice(0, MOST_PEOPLE).map((address) => toShown(address)),
            subject: toShown(facts.subject),
            atMs: facts.atMs,
            snippet: toShown(message.snippet),
            labels: message.labels.map((id) => toShown(found.labelNames.get(id) ?? id)),
            isUnread: message.labels.includes('UNREAD'),
            hasAttachments: message.payload?.mimeType === 'multipart/mixed',
          });
        }

        return done({
          accountID: asked.accountID,
          messages,
          next: found.next,
        });
      },
    },
  );
}

const AT_ONCE = 10;

// One that went between the list and its read is left out, and any other failure ends the search.
async function readMessages(
  gmail: Gmail,
  ids: readonly string[],
): Promise<readonly GmailMessage[]> {
  const found: GmailMessage[] = [];

  for (let start = 0; start < ids.length; start += AT_ONCE) {
    const batch = await Promise.all(
      ids.slice(start, start + AT_ONCE).map((id) => readHeaders(gmail, id)),
    );

    found.push(...batch.flatMap((message) => message ?? []));
  }

  return found;
}

async function readHeaders(gmail: Gmail, id: string): Promise<GmailMessage | null> {
  try {
    return await gmail.readMessage(id, 'metadata');
  } catch (error) {
    if (error instanceof GoogleAnswerError && error.isMissing) {
      return null;
    }

    throw error;
  }
}
