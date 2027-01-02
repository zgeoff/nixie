import type { Files, StagedFile } from '@heynixie/files';
import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import { decodeCharset, parseContentType } from '@heynixie/mail-text';
import { collectTextParts } from '@heynixie/page-text';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
import { accountIDInput } from '../../sends/account-id-input.ts';
import { buildGoogleRead } from '../../sends/build-google-read.ts';
import type { ReadDeps } from '../../sends/build-google-read.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import { toShown } from '../../words/to-shown.ts';
import { MESSAGE_SUBJECT_TYPE, MOST_FILE_BYTES } from '../constants.ts';
import { buildMailFacts } from '../mail/build-mail-facts.ts';
import { collectMailContent } from '../mail/collect-mail-content.ts';
import type { MailAttachment } from '../mail/collect-mail-content.ts';
import type { MailFacts } from '../mail/mail-facts.ts';
import { writeSeenMail } from '../mail/write-seen-mail.ts';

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
  accountID: accountIDInput,
});

const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

const attachmentOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  name: field.outsideText(),
  type: field.outsideText(),
  bytes: z.int(),

  text: field.outsideText().nullable(),
  part: z.int(),
  parts: z.int(),
  picture: field.file({ types: [...PICTURE_TYPES], isShown: true }).nullable(),
  file: field.file().nullable(),
});

type FoundContent =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'picture' | 'file'; readonly staged: StagedFile };

interface FoundAttachment {
  readonly googleID: string;
  readonly facts: MailFacts;
  readonly file: Pick<MailAttachment, 'name' | 'type' | 'bytes'>;
  readonly content: FoundContent;
}

const PART_BYTES = 20_000;

interface AttachmentDeps extends ReadDeps {
  readonly files: Pick<Files, 'stage' | 'save'>;
}

export function buildMailReadAttachment(deps: AttachmentDeps) {
  return buildGoogleRead<
    z.output<typeof attachmentInput>,
    z.output<typeof attachmentOutput>,
    FoundAttachment
  >(deps, {
    toolName: 'gmail_read_attachment',
    description:
      'Reads one Gmail attachment and returns its text in parts or a file ID. Use an attachment ID from gmail_read. For an image, picture holds its file ID in scripts. For other attachments without text, such as PDFs, file holds the file ID. You can read attachments up to 25 MiB.',
    input: attachmentInput,
    output: attachmentOutput,
    permission: 'gmail',
    contacts: [GMAIL_ORIGIN],
    describe: () => ({ sentence: 'Read an attachment of a mail', fields: [] }),
    pickItemID: (input) => input.messageID,
    read: async (asked, line) => {
      invariant(asked.item, 'a read of an attachment names its mail');

      const googleID = asked.item.googleID;
      const gmail = createGmail(deps.callAccount, line, line.accountID);

      const message = await gmail.readMessage(googleID, 'full');

      const file = collectMailContent(message).attachments.find(
        (one) => one.attachmentID === asked.input.attachmentID,
      );

      if (file === undefined) {
        throw new SendRefusedError(
          'The mail has no attachment with this ID. gmail_read lists the ones it has.',
          { changed: 'nothing' },
        );
      }

      if (file.bytes > MOST_FILE_BYTES) {
        throw new SendRefusedError(
          'The attachment is over 25 MiB, which is the most that nixie reads.',
          { changed: 'nothing' },
        );
      }

      const kind = pickContentKind(file.type);
      const found = { googleID, facts: buildMailFacts(message), file };

      const bytes =
        file.part.attachmentID === null
          ? (file.part.data ?? new Uint8Array())
          : await gmail.readAttachment(googleID, file.part.attachmentID);

      if (kind !== 'text') {
        const staged = await deps.files.stage(
          { name: file.name, mediaType: file.type, bytes },
          line,
        );

        return { ...found, content: { kind, staged } };
      }

      const type = parseContentType(file.part.headers.get('content-type')?.[0]);
      const text = decodeCharset(bytes, type.parameters.get('charset') ?? 'utf8');

      return { ...found, content: { kind, text } };
    },
    record: async (tx, asked, found) => {
      const ids = await writeSeenMail(tx, {
        accountID: asked.accountID,
        googleID: found.googleID,
        facts: found.facts,
      });

      const content = found.content;
      const parts = content.kind === 'text' ? collectTextParts(content.text, PART_BYTES) : [''];
      const number = asked.input.part ?? 1;
      const text = parts[number - 1];

      if (text === undefined) {
        return refuse({ kind: 'no-part' as const });
      }

      const saved =
        content.kind === 'text'
          ? null
          : await deps.files.save(tx.wired, content.staged, {
              madeWith: { type: MESSAGE_SUBJECT_TYPE, id: ids.messageID },
            });

      return done({
        accountID: asked.accountID,
        name: toShown(found.file.name),
        type: toShown(found.file.type),
        bytes: found.file.bytes,
        text: content.kind === 'text' ? text : null,
        part: number,
        parts: parts.length,
        picture: content.kind === 'picture' ? (saved?.id ?? null) : null,
        file: content.kind === 'file' ? (saved?.id ?? null) : null,
      });
    },
  });
}

function pickContentKind(type: string): FoundContent['kind'] {
  if (PICTURE_TYPES.some((picture) => picture === type)) {
    return 'picture';
  }

  return type.startsWith('text/') || type === 'application/json' ? 'text' : 'file';
}
