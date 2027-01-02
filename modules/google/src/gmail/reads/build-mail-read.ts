import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin } from '@heynixie/kernel';
import { decodeCharset, parseContentType } from '@heynixie/mail-text';
import { collectTextParts } from '@heynixie/page-text';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
import { accountIDInput } from '../../sends/account-id-input.ts';
import { buildGoogleRead } from '../../sends/build-google-read.ts';
import type { ReadDeps } from '../../sends/build-google-read.ts';
import { getNamedItem } from '../../sends/get-named-item.ts';
import type { GoogleOptions } from '../../types.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import type { Gmail, GmailDraft } from '../../wire/gmail/create-gmail.ts';
import type { GmailMessage, GmailPart } from '../../wire/gmail/parse-gmail-message.ts';
import { cutShown } from '../../words/cut-shown.ts';
import { toShown } from '../../words/to-shown.ts';
import { DRAFT_SUBJECT_TYPE, MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { buildDraftFacts } from '../mail/build-draft-facts.ts';
import { buildMailFacts } from '../mail/build-mail-facts.ts';
import { collectMailContent } from '../mail/collect-mail-content.ts';
import type { DraftFacts } from '../mail/draft-facts.ts';
import type { MailFacts } from '../mail/mail-facts.ts';
import { writeSeenDraft } from '../mail/write-seen-draft.ts';
import { writeSeenMail } from '../mail/write-seen-mail.ts';
import type { FoundWords, ReadWords } from '../words/make-read-words.ts';
import { renderLinkAddresses } from '../words/render-link-addresses.ts';

const part = z
  .int()
  .min(1)
  .exactOptional()
  .describe('The part of a long text to read, from 1 to parts. Leave it out for the first.');

const readInput = z
  .strictObject({
    messageID: field
      .id(MESSAGE_SUBJECT_TYPE)
      .exactOptional()
      .describe('The ID of the message, such as gms_4k2p. Leave it out to read a draft.'),
    draftID: field
      .id(DRAFT_SUBJECT_TYPE)
      .exactOptional()
      .describe('The ID of a draft that gmail_draft made, such as gdr_8s1d.'),
    part,
    accountID: accountIDInput,
  })
  .refine((input) => (input.messageID === undefined) !== (input.draftID === undefined), {
    error: 'give either messageID or draftID',
  });

const listedAttachment = z.object({
  // null for a file of a draft, which nothing reads.
  attachmentID: z.string().nullable(),
  name: field.outsideText(),
  type: field.outsideText(),
  bytes: z.int(),
});

const readOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  messageID: field.id(MESSAGE_SUBJECT_TYPE).nullable(),
  draftID: field.id(DRAFT_SUBJECT_TYPE).nullable(),
  threadID: field.id(THREAD_SUBJECT_TYPE).nullable(),
  from: field.outsideText().nullable(),

  // Empty for a draft, as its labels are.
  replyTo: z.array(field.outsideText()),
  to: z.array(field.outsideText()),
  cc: z.array(field.outsideText()),
  bcc: z.array(field.outsideText()),

  // Everyone in the three lists, which each show the first 50.
  recipients: z.int(),
  subject: field.outsideText(),
  atMs: field.time().nullable(),
  labels: z.array(field.outsideText()),

  // null, and unsupported true, for HTML alone that nixie couldn't read.
  text: field.outsideText().nullable(),
  part: z.int(),
  parts: z.int(),
  unsupported: z.boolean(),
  attachments: z.array(listedAttachment),
  attachmentsTotal: z.int(),
});

interface FoundFile {
  readonly attachmentID: string | null;
  readonly name: string;
  readonly type: string;
  readonly bytes: number;
}

type FoundItem =
  | { readonly kind: 'message'; readonly googleID: string; readonly facts: MailFacts }
  | {
      readonly kind: 'draft';
      readonly googleID: string;
      readonly raw: GmailDraft['raw'];
      readonly facts: DraftFacts;
    };

interface ReadMail {
  readonly item: FoundItem;
  readonly words: FoundWords;
  readonly files: readonly FoundFile[];

  // By name.
  readonly labels: readonly string[];
}

interface FoundMail extends ReadMail, Pick<ActionOrigin, 'cause'> {}

const PART_BYTES = 20_000;
const MOST_LISTED = 50;

interface MailReadDeps extends ReadDeps, Pick<GoogleOptions, 'tagLinks'> {
  readonly readWords: ReadWords;
}

export function buildMailRead(deps: MailReadDeps) {
  return buildGoogleRead<z.output<typeof readInput>, z.output<typeof readOutput>, FoundMail>(deps, {
    toolName: 'gmail_read',
    description:
      "Opens one message or draft of {{ owner.name }}'s Gmail, and returns its people, subject, labels, text and attachments. replyTo holds the addresses that the mail asks for its answers at. Use it for a mail that gmail_search found or that woke you, and for a draft that changed in Gmail before you send it. A long text comes in parts, and parts says how many. A mail with HTML alone can come back with unsupported and no text. gmail_read_attachment opens an attachment, and gmail_reply answers the mail.",
    input: readInput,
    output: readOutput,
    permission: 'gmail',
    contacts: [GMAIL_ORIGIN],
    describe: () => ({ sentence: 'Read a mail', fields: [] }),
    pickItemID: (input) => input.messageID ?? input.draftID ?? null,
    read: async (asked, line) => {
      const gmail = createGmail(deps.callAccount, line, line.accountID);
      const read = asked.input.messageID === undefined ? readDraft : readMessage;

      const found = await read(
        gmail,
        getNamedItem(asked.item).googleID,
        deps.readWords,
        line.signal,
      );

      return { ...found, cause: line.action.cause };
    },
    record: async (tx, asked, found) => {
      const item = found.item;
      const facts = item.facts;
      const accountID = asked.accountID;

      const ids = await match(item)
        .with({ kind: 'message' }, async (message) => {
          const seen = await writeSeenMail(tx, { accountID, ...message });

          return { ...seen, draftID: null };
        })
        .with({ kind: 'draft' }, async (draft) => {
          const draftID = await writeSeenDraft(tx, { accountID, ...draft });

          return { messageID: null, threadID: null, draftID };
        })
        .exhaustive();

      const unsupported = found.words.kind === 'unsupported';
      const words = found.words.kind === 'read' ? found.words.read : { text: '', links: [] };

      const draftText =
        item.kind === 'draft' && item.facts.text.trim() !== '' ? item.facts.text : null;

      const linkedText =
        deps.tagLinks === null || draftText !== null
          ? renderLinkAddresses(words)
          : await deps.tagLinks(tx.wired, { cause: found.cause }, words);

      // The words of a draft stay as they are, because the assistant may write them into a new one.
      const text = draftText ?? linkedText;

      if (text === null) {
        return refuse({ kind: 'no-conversation' as const });
      }

      const parts = collectTextParts(text, PART_BYTES);
      const number = asked.input.part ?? 1;
      const shown = parts[number - 1];

      if (shown === undefined) {
        return refuse({ kind: 'no-part' as const });
      }

      const bcc = item.kind === 'draft' ? item.facts.bcc : [];

      return done({
        accountID,
        ...ids,
        from: item.kind === 'draft' ? null : toShown(item.facts.from),
        replyTo: item.kind === 'draft' ? [] : toShownList(item.facts.replyTo),
        to: toShownList(facts.to),
        cc: toShownList(facts.cc),
        bcc: toShownList(bcc),
        recipients: facts.to.length + facts.cc.length + bcc.length,
        subject: item.kind === 'draft' ? cutShown(facts.subject) : toShown(facts.subject),
        atMs: item.kind === 'draft' ? null : item.facts.atMs,
        labels: found.labels.map((name) => toShown(name)),
        text: unsupported ? null : shown,
        part: number,
        parts: parts.length,
        unsupported,
        attachments: found.files.slice(0, MOST_LISTED).map((file) => ({
          attachmentID: file.attachmentID,
          name: toShown(file.name),
          type: toShown(file.type),
          bytes: file.bytes,
        })),
        attachmentsTotal: found.files.length,
      });
    },
  });
}

async function readDraft(
  gmail: Gmail,
  googleID: string,
  readWords: ReadWords,
  signal: AbortSignal,
): Promise<ReadMail> {
  const draft = await gmail.readDraft(googleID);

  const facts = buildDraftFacts(draft);

  const words = await readWords(
    { text: facts.text, html: facts.html === '' ? null : facts.html },
    signal,
  );

  return {
    item: { kind: 'draft', googleID, raw: draft.raw, facts },
    words,
    files: facts.files.map((file) => ({
      attachmentID: null,
      name: file.name,
      type: file.type,
      bytes: file.bytes,
    })),
    labels: [],
  };
}

async function readMessage(
  gmail: Gmail,
  googleID: string,
  readWords: ReadWords,
  signal: AbortSignal,
): Promise<ReadMail> {
  const message = await gmail.readMessage(googleID, 'full');

  const content = collectMailContent(message);

  const text = await readPartText(gmail, message, content.textPart);

  const isPlain = text !== null && text.trim() !== '';
  const html = isPlain ? null : await readPartText(gmail, message, content.htmlPart);

  const words = await readWords({ text, html }, signal);
  const labels = await gmail.readLabels();

  const names = new Map([...labels].map((label) => [label.id, label.name]));

  return {
    item: { kind: 'message', googleID, facts: buildMailFacts(message) },
    words,
    files: content.attachments,
    labels: message.labels.map((id) => names.get(id) ?? id),
  };
}

// Gmail gives a long body by an ID of its own.
async function readPartText(
  gmail: Gmail,
  message: GmailMessage,
  words: GmailPart | null,
): Promise<string | null> {
  if (words === null) {
    return null;
  }

  const bytes =
    words.attachmentID === null
      ? (words.data ?? new Uint8Array())
      : await gmail.readAttachment(message.id, words.attachmentID);

  const type = parseContentType(words.headers.get('content-type')?.[0]);

  return decodeCharset(bytes, type.parameters.get('charset') ?? 'utf8');
}

function toShownList(addresses: readonly string[]): string[] {
  return addresses.slice(0, MOST_LISTED).map((address) => toShown(address));
}
