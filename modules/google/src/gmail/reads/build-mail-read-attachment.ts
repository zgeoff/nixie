import type { Files, StagedFile } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import { decodeCharset, parseContentType } from '@heynixie/mail-text';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE } from '../../constants.ts';
import { accountIDSchema } from '../../state/account-id-schema.ts';
import { MESSAGE_SUBJECT_TYPE, MOST_FILE_BYTES } from '../constants.ts';
import type { GmailRefusal } from '../gmail-refusal.ts';
import { buildMailFacts } from '../mail/build-mail-facts.ts';
import { collectMailContent } from '../mail/collect-mail-content.ts';
import type { MailAttachment } from '../mail/collect-mail-content.ts';
import type { MailFacts } from '../mail/mail-facts.ts';
import { writeSeenMail } from '../mail/write-seen-mail.ts';
import { collectTextParts } from '../words/collect-text-parts.ts';
import { escapeLinkTags } from '../words/escape-link-tags.ts';
import { toShown } from '../words/to-shown.ts';
import { buildGmailRead } from './build-gmail-read.ts';
import type { GmailReadDeps } from './build-gmail-read.ts';
import { optionalAccountID } from './optional-account-id.ts';

const attachmentInput = z.strictObject({
  messageID: field
    .id(MESSAGE_SUBJECT_TYPE)
    .describe('The ID of the message that holds the attachment, such as gms_4k2p.'),
  attachmentID: z
    .string()
    .min(1)
    .describe('The ID of the attachment, as gmail_read lists it, such as 1.2.'),
  part: z
    .int()
    .min(1)
    .exactOptional()
    .describe('The part of a long text to read, from 1 to parts. Leave it out for the first.'),
  accountID: optionalAccountID,
});

const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

const attachmentOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  name: field.outsideText(),
  type: field.outsideText(),
  bytes: z.int(),

  // null for a picture, and for a type that nixie can't read.
  text: field.outsideText().nullable(),
  part: z.int(),
  parts: z.int(),
  picture: field.file({ types: [...PICTURE_TYPES], isShown: true }).nullable(),
  unsupported: z.boolean(),
});

type FoundContent =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'picture'; readonly staged: StagedFile }
  | { readonly kind: 'unsupported' };

interface FoundAttachment {
  readonly googleID: string;
  readonly facts: MailFacts;
  readonly file: Pick<MailAttachment, 'name' | 'type' | 'bytes'>;
  readonly content: FoundContent;
}

const PART_BYTES = 20_000;

interface AttachmentDeps extends GmailReadDeps {
  readonly files: Pick<Files, 'stage' | 'save'>;
}

export function buildMailReadAttachment(deps: AttachmentDeps) {
  return buildGmailRead<
    z.output<typeof attachmentInput>,
    z.output<typeof attachmentOutput>,
    FoundAttachment
  >(deps, {
    toolName: 'gmail_read_attachment',
    description:
      'Reads one attachment of a message that gmail_read opened. A text or JSON file comes back as text, in parts when it is long, and a picture as one that you see. Any other type, such as a PDF, comes back with unsupported and no text.',
    input: attachmentInput,
    output: attachmentOutput,
    sentence: 'Read an attachment of a mail',
    pickItemID: (input) => input.messageID,
    read: async (gmail, asked, context) => {
      const googleID = asked.googleID;

      if (googleID === null) {
        return { kind: 'refused', refusal: { kind: 'unknown-item' } };
      }

      const message = await gmail.readMessage(googleID, 'full');

      const file = collectMailContent(message).attachments.find(
        (one) => one.attachmentID === asked.input.attachmentID,
      );

      if (file === undefined) {
        return { kind: 'refused', refusal: { kind: 'no-attachment' } };
      }

      if (file.bytes > MOST_FILE_BYTES) {
        return { kind: 'refused', refusal: { kind: 'too-big' } };
      }

      const kind = pickContentKind(file.type);
      const found = { googleID, facts: buildMailFacts(message), file };

      if (kind === 'unsupported') {
        return { kind: 'found', found: { ...found, content: { kind } } };
      }

      const bytes =
        file.part.attachmentID === null
          ? (file.part.data ?? new Uint8Array())
          : await gmail.readAttachment(googleID, file.part.attachmentID);

      if (kind === 'picture') {
        const staged = await deps.files.stage(
          { name: file.name, mediaType: file.type, bytes },
          context,
        );

        return { kind: 'found', found: { ...found, content: { kind, staged } } };
      }

      const type = parseContentType(file.part.headers.get('content-type')?.[0]);
      const text = decodeCharset(bytes, type.parameters.get('charset') ?? 'utf8');

      return { kind: 'found', found: { ...found, content: { kind, text } } };
    },
    record: async (tx, asked, found) => {
      const ids = await writeSeenMail(
        tx,
        { accountID: asked.accountID, googleID: found.googleID, facts: found.facts },
        deps.options.keepSeenMs,
      );

      const content = found.content;

      const parts =
        content.kind === 'text' ? collectTextParts(escapeLinkTags(content.text), PART_BYTES) : [''];

      const number = asked.input.part ?? 1;
      const text = parts[number - 1];

      if (text === undefined) {
        return refuse<GmailRefusal>({ kind: 'no-part' });
      }

      const saved =
        content.kind === 'picture'
          ? await deps.files.save(tx.wired, content.staged, {
              copies: [{ type: MESSAGE_SUBJECT_TYPE, id: ids.messageID }],
            })
          : null;

      return done({
        accountID: accountIDSchema.parse(asked.accountID),
        name: toShown(found.file.name),
        type: toShown(found.file.type),
        bytes: found.file.bytes,
        text: content.kind === 'text' ? text : null,
        part: number,
        parts: parts.length,
        picture: saved?.id ?? null,
        unsupported: content.kind === 'unsupported',
      });
    },
  });
}

function pickContentKind(type: string): FoundContent['kind'] {
  if (PICTURE_TYPES.some((picture) => picture === type)) {
    return 'picture';
  }

  return type.startsWith('text/') || type === 'application/json' ? 'text' : 'unsupported';
}
