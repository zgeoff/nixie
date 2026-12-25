import { cleanAttachmentName } from '@heynixie/mail-text';
import type { GmailMessage, GmailPart } from '../../wire/gmail/parse-gmail-message.ts';

export interface MailAttachment {
  // The place of its part in the mail, which stays the same, such as 1.2.
  readonly attachmentID: string;
  readonly name: string;
  readonly type: string;
  readonly bytes: number;
  readonly part: GmailPart;
}

export interface MailContent {
  // The first of each that is no attachment, or null.
  readonly textPart: GmailPart | null;
  readonly htmlPart: GmailPart | null;
  readonly attachments: readonly MailAttachment[];
}

// Gmail leaves the ID of a mail's root part empty, which is the file itself when the mail is one file.
const ROOT_PART = '0';

export function collectMailContent(message: GmailMessage): MailContent {
  const parts = message.payload === null ? [] : collectLeaves(message.payload);

  const findWords = (type: string): GmailPart | null =>
    parts.find((part) => part.filename === '' && part.mimeType === type) ?? null;

  const textPart = findWords('text/plain');
  const htmlPart = findWords('text/html');

  return {
    textPart,
    htmlPart,
    attachments: parts
      .filter((part) => part !== textPart && part !== htmlPart && isAttachment(part))
      .map((part) => ({
        attachmentID: part.partID === '' ? ROOT_PART : part.partID,
        name: cleanAttachmentName(part.filename),
        type: part.mimeType,
        bytes: part.size,
        part,
      })),
  };
}

function collectLeaves(part: GmailPart): readonly GmailPart[] {
  return part.mimeType.startsWith('multipart/')
    ? part.parts.flatMap((child) => collectLeaves(child))
    : [part];
}

function isAttachment(part: GmailPart): boolean {
  return part.filename !== '' || part.attachmentID !== null;
}
