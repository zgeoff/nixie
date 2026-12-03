import type { ApprovalRead } from '../types';
import type { MailDraft, MailEdit } from './types';

// The parts of the mail that the user changed from what the card showed, or null when the draft
// equals the card. A reply has no subject to change.
export function pickMailEdit(
  body: NonNullable<ApprovalRead['body']>,
  draft: MailDraft,
): MailEdit | null {
  const isSubjectEdited =
    body.mailEdit?.subject === true && draft.subject !== (body.fields['subject'] ?? '');

  const isTextEdited = draft.text !== (body.fields['text'] ?? '');

  if (!isSubjectEdited && !isTextEdited) {
    return null;
  }

  return {
    ...(isSubjectEdited ? { subject: draft.subject } : {}),
    ...(isTextEdited ? { text: draft.text } : {}),
  };
}
