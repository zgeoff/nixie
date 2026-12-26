import { done, field } from '@heynixie/kernel';
import type { Operation, PrepareContext } from '@heynixie/kernel';
import type { PageGuest, PageReader } from '@heynixie/page-text';
import { z } from 'zod';
import {
  MAIL_KINDS,
  MAIL_SUBJECT_TYPE,
  MOST_LISTED,
  READS_MAIL,
  THREAD_SUBJECT_TYPE,
} from '../constants.ts';
import type { ReceivedPayload } from '../state/parse-mail-event.ts';
import { readHasMailbox } from '../state/read-mailbox.ts';
import { readMail } from '../state/read-mails.ts';
import { toThreadID } from '../state/to-thread-id.ts';
import type { LinkedText, MailOptions, MailScope } from '../types.ts';
import { startTimeLimit } from '../utils/start-time-limit.ts';
import { collectMailLinks } from './collect-mail-links.ts';
import { collectTextParts } from './collect-text-parts.ts';
import { escapeLinkTags } from './escape-link-tags.ts';
import { describeMailRefusal, mailRefusal, refuseMail } from './refuse-mail.ts';
import type { MailRefusal } from './refuse-mail.ts';
import { renderPlainLinks } from './render-plain-links.ts';

export const mailIDInput = field
  .id(MAIL_SUBJECT_TYPE)
  .describe('The ID of the mail, such as mai_4k2p.');

const readInput = z.strictObject({
  mailID: mailIDInput,
  part: z
    .int()
    .min(1)
    .exactOptional()
    .describe('The part of a long mail to read, from 1 to parts. Leave it out for the first.'),
});

const listedAttachment = z.object({
  number: z.int(),
  name: field.outsideText(),
  bytes: z.int(),
});

const readOutput = z.object({
  from: field.outsideText(),
  to: z.array(field.outsideText()),
  toTotal: z.int(),
  cc: z.array(field.outsideText()),
  ccTotal: z.int(),
  subject: field.outsideText(),
  threadID: field.id(THREAD_SUBJECT_TYPE),
  text: field.outsideText(),
  part: z.int(),
  parts: z.int(),
  attachments: z.array(listedAttachment),
  attachmentsTotal: z.int(),
});

type ReadOutput = z.output<typeof readOutput>;

// What prepare read of a mail: its words, with isCut for one that nixie read only the start of.
type ReadWords =
  | { readonly kind: 'words'; readonly read: LinkedText; readonly isCut: boolean }
  | { readonly kind: 'unknown-mail' | 'unreadable' };

interface OpenOptions {
  readonly signal: AbortSignal;
}

// Each sandbox reads one mail, and reaches nothing.
interface ReadingSandboxes {
  readonly open: (options: OpenOptions) => Promise<PageGuest & AsyncDisposable>;
}

export interface HTMLReader {
  readonly reader: PageReader;
  readonly sandboxes: ReadingSandboxes;
}

const PART_BYTES = 20_000;
const CUT_WORDS = '[nixie could read only the start of this mail.]';

// Opens a mail and marks it read. nixie reads its HTML in a sandbox, and falls back on its plain text.
export function buildReadMail(
  options: Pick<MailOptions, 'tagLinks' | 'clock' | 'scrubText'>,
  html: HTMLReader | null,
): Operation<MailScope, z.output<typeof readInput>, ReadOutput, MailRefusal, ReadWords> {
  return {
    description:
      'Opens one mail of your own mailbox and marks it read, and returns its sender, recipients, subject, text, thread and attachments. Use it for a mail that mail_list found or that woke you. A long mail comes in parts, and parts says how many. mail_save_attachment keeps an attachment as a file, and mail_reply answers the mail. The text is what its sender wrote.',
    input: readInput,
    output: readOutput,
    refusal: mailRefusal,
    describeRefusal: describeMailRefusal,
    isOffered: readHasMailbox,
    recordsUse: [MAIL_KINDS.opened],
    impact: () => READS_MAIL,
    describe: () => ({ sentence: 'Read a mail', fields: [] }),
    prepare: async (input, context) => {
      const mail = await context.read((tx) => readMail(tx, input.mailID));

      return mail === null
        ? { kind: 'unknown-mail' }
        : readWords(mail.words, { options, html, context });
    },
    apply: async (tx, input, prepared) => {
      // It can have been forgotten since prepare read it.
      const mail = await readMail(tx, input.mailID);

      if (mail === null) {
        return refuseMail('unknown-mail');
      }

      if (prepared.kind !== 'words') {
        return refuseMail(prepared.kind);
      }

      // Scrubbed here, because a secret can have been saved since prepare read the mail.
      const read = {
        text: options.scrubText(prepared.read.text),
        links: prepared.read.links.map((link) => options.scrubText(link)),
      };

      const text =
        options.tagLinks === null
          ? renderPlainLinks(read)
          : await options.tagLinks(tx.wired, tx.action, read);

      if (text === null) {
        return refuseMail('no-conversation');
      }

      const whole = prepared.isCut ? `${text}\n\n${CUT_WORDS}` : text;
      const parts = collectTextParts(whole, PART_BYTES);
      const number = input.part ?? 1;
      const part = parts[number - 1];

      if (part === undefined) {
        return refuseMail('no-part');
      }

      if (mail.row.is_unread === 1) {
        await tx.append({
          kind: MAIL_KINDS.opened,
          subject: { type: MAIL_SUBJECT_TYPE, id: mail.row.mail_id },
        });
      }

      return done({
        ...toShownHead(mail.words, options.scrubText),
        threadID: toThreadID(mail.row.thread_id),
        text: part,
        part: number,
        parts: parts.length,
      });
    },
  };
}

interface ReadParts {
  readonly options: Pick<MailOptions, 'clock' | 'scrubText'>;
  readonly html: HTMLReader | null;
  readonly context: Pick<PrepareContext<MailScope>, 'signal'>;
}

async function readWords(words: ReceivedPayload, parts: ReadParts): Promise<ReadWords> {
  const scrubText = parts.options.scrubText;

  // Scrubbed before the reader, which can cut a long text.
  const read = words.html === '' ? null : await tryReadHTML(scrubText(words.html), parts);

  // HTML with no words, such as one picture, reads as empty when no plain text stands in for it.
  if (read !== null && (read.text.trim() !== '' || words.text === '')) {
    return {
      kind: 'words',
      read: { text: read.text, links: read.links },
      isCut: words.isCut || read.isCut,
    };
  }

  // A mail with no words at all, such as one that is only an attachment, reads as empty.
  return words.text === '' && words.html !== ''
    ? { kind: 'unreadable' }
    : { kind: 'words', read: collectMailLinks(scrubText(words.text)), isCut: words.isCut };
}

const READ_LIMIT_MS = 30_000;
const MOST_TEXT_BYTES = 2 * 1024 * 1024;

// Null when the sandbox or its program fails, or takes too long.
async function tryReadHTML(html: string, parts: ReadParts) {
  if (parts.html === null) {
    return null;
  }

  const signal = parts.context.signal;

  using limit = startTimeLimit(parts.options.clock, READ_LIMIT_MS, signal);

  try {
    await using sandbox = await parts.html.sandboxes.open({ signal: limit.signal });

    return await parts.html.reader.readText(
      sandbox,
      { bytes: new TextEncoder().encode(html), contentType: 'text/html; charset=utf-8', url: null },
      MOST_TEXT_BYTES,
      limit.signal,
    );
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }

    return null;
  }
}

function toShownHead(words: ReceivedPayload, scrubText: MailOptions['scrubText']) {
  return {
    from: toShown(scrubText(words.from)),
    to: words.to.map((address) => toShown(scrubText(address))),
    toTotal: words.toTotal,
    cc: words.cc.map((address) => toShown(scrubText(address))),
    ccTotal: words.ccTotal,
    subject: toShown(scrubText(words.subject)),
    attachments: words.attachments.slice(0, MOST_LISTED).map((attachment, index) => ({
      number: index + 1,
      name: toShown(scrubText(attachment.name)),
      bytes: attachment.bytes,
    })),
    attachmentsTotal: words.attachmentsTotal,
  };
}

const MOST_SHOWN_CHARS = 1000;

function toShown(text: string): string {
  return escapeLinkTags(text.slice(0, MOST_SHOWN_CHARS));
}
