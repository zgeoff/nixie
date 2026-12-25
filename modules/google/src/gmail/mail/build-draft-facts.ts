import { collectAddresses, parseMail, parseMailHeaders } from '@heynixie/mail-text';
import type { GmailDraft } from '../../wire/gmail/create-gmail.ts';
import type { DraftFacts } from './draft-facts.ts';

export function buildDraftFacts(draft: GmailDraft): DraftFacts {
  const mail = parseMail(draft.raw);
  const headers = parseMailHeaders(draft.raw);

  return {
    threadGoogleID: draft.message.threadID,
    to: [...mail.to],
    cc: [...mail.cc],
    bcc: collectAddresses(headers.get('bcc') ?? []),
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    files: mail.attachments.map((file) => ({
      name: file.name,
      type: file.mediaType,
      bytes: file.content.byteLength,
    })),
    isCut: mail.isCut,
  };
}
