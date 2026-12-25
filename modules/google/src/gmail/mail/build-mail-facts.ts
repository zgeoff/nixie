import { collectAddresses, decodeHeaderWords } from '@heynixie/mail-text';
import type { GmailMessage, MailHeaders } from '../../wire/gmail/parse-gmail-message.ts';
import type { MailFacts } from './mail-facts.ts';

const MOST_SUBJECT_CHARS = 1000;
const MOST_FROM_CHARS = 1000;
const MOST_REFERENCES = 100;

export function buildMailFacts(message: GmailMessage): MailFacts {
  const headers: MailHeaders = message.payload?.headers ?? new Map();

  const collect = (name: string): string[] => [
    ...new Set(collectAddresses(headers.get(name) ?? [])),
  ];

  const pick = (name: string): string => decodeHeaderWords(headers.get(name)?.[0] ?? '');

  return {
    threadGoogleID: message.threadID,
    headerID: collectIDs(headers.get('message-id') ?? [])[0] ?? null,
    references: [
      ...new Set([
        ...collectIDs(headers.get('in-reply-to') ?? []),
        ...collectIDs(headers.get('references') ?? []).toReversed(),
      ]),
    ].slice(0, MOST_REFERENCES),
    from: pick('from').slice(0, MOST_FROM_CHARS),
    fromAddress: collect('from')[0] ?? '',
    replyTo: collect('reply-to'),
    to: collect('to'),
    cc: collect('cc'),
    subject: pick('subject').slice(0, MOST_SUBJECT_CHARS),
    atMs: message.atMs,
  };
}

function collectIDs(values: readonly string[]): string[] {
  return values
    .flatMap((value) => [...value.matchAll(/<(?<id>[^<>\s]{1,998})>/gu)])
    .map((match) => match.groups?.['id'] ?? '');
}
