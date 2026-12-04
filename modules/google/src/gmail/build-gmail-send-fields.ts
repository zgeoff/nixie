import type { JSONObject, StoredDestinationPermission } from '@heynixie/log/records';
import type { BodyFields } from '@heynixie/policy/action';
import { annotateRecipients } from './annotate-recipients';
import type { GmailCard } from './gmail-card';
import { gmailToolNames } from './gmail-tool-names';

// The card of a send, from the facts that `prepare` read, with each recipient beside the permission
// the decision gave it. A send's subject and a mail's HTML come from the call's input, so a reopened
// card shows the user's edit. An empty field leaves the card.
export function buildGmailSendFields(
  tool: string,
  card: GmailCard,
  permissions: ReadonlyMap<string, StoredDestinationPermission | null>,
  input: JSONObject,
): BodyFields {
  const isDraft = tool === gmailToolNames.sendDraft;
  const inputSubject = input['subject'];
  const cardSubject = typeof inputSubject === 'string' && !isDraft ? inputSubject : card['subject'];
  const cardHTML = isDraft ? card['html'] : input['html'];

  const everyone = [card['to'], card['cc'], card['bcc']].filter(
    (list): list is string => list !== undefined && list !== '',
  );

  const fields = Object.fromEntries(
    [
      ['from', card['from']],
      ['to', annotateRecipients(card['to'], permissions)],
      ['cc', annotateRecipients(card['cc'], permissions)],
      ['bcc', annotateRecipients(card['bcc'], permissions)],
      ['subject', cardSubject],
      ['inReplyTo', card['inReplyTo']],
      ['text', card['text']],
      ['files', card['files']],
      ['replyWake', card['replyWake']],
    ].filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== ''),
  );

  const from = card['from'] ?? '';
  const subject = cardSubject ?? '';
  const html = typeof cardHTML === 'string' ? cardHTML : undefined;

  // the HTML body shows in its own frame, so the raw markup stays off the card's fields
  const body = {
    hiddenFields: ['html'],
    ...(html === undefined || html === '' ? {} : { html }),
  };

  if (tool === gmailToolNames.reply) {
    return {
      status: 'fields',
      fields,
      sentence: `Reply to ${card['replyTo'] ?? ''} from ${from}: "${subject}"`,
      approveLabel: 'Send reply',
      mailEdit: { subject: false },
      ...body,
    };
  }

  return {
    status: 'fields',
    fields,
    sentence:
      tool === gmailToolNames.sendDraft
        ? `Send a draft from ${from} to ${everyone.join(', ')}: "${subject}"`
        : `Send an email from ${from} to ${everyone.join(', ')}: "${subject}"`,
    approveLabel: 'Send email',
    ...(tool === gmailToolNames.sendDraft ? {} : { mailEdit: { subject: true } }),
    ...body,
  };
}
