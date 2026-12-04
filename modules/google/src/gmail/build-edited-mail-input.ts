import type { JSONObject } from '@heynixie/log/records';
import type { InputEdit, InputEditRequest } from '@heynixie/policy/action';
import { gmailToolNames } from './gmail-tool-names';
import { replyArgumentsSchema, sendArgumentsSchema } from './send-arguments-schema';

// The input of a send or a reply as the user edited it. A changed text drops the HTML body, and
// `edited` marks which parts the user changed, for the result. The edited input passes the tool's own schema. A reply
// takes no subject, because the thread sets it, and an edit that equals the call is no edit.
export function buildEditedMailInput(request: InputEditRequest): InputEdit {
  if (request.tool === gmailToolNames.send) {
    return buildEditedSend(request);
  }

  if (request.tool === gmailToolNames.reply) {
    return buildEditedReply(request);
  }

  return { status: 'none' };
}

function buildEditedSend(request: InputEditRequest): InputEdit {
  const original = sendArgumentsSchema.safeParse(request.input);

  if (!original.success) {
    return { status: 'refused', reason: 'mail_unreadable' };
  }

  const subject = request.mail.subject ?? original.data.subject;
  const text = request.mail.text ?? original.data.text;

  if (subject === original.data.subject && text === original.data.text) {
    return { status: 'unchanged' };
  }

  const edited = {
    ...dropHTML(request.input, text !== original.data.text),
    subject,
    text,
    edited: { subject: subject !== original.data.subject, text: text !== original.data.text },
  };

  return sendArgumentsSchema.safeParse(edited).success
    ? { status: 'edited', input: edited }
    : { status: 'refused', reason: 'mail_edit_invalid' };
}

function dropHTML(input: JSONObject, isDropped: boolean): JSONObject {
  const { html: _html, ...rest } = input;

  return isDropped ? rest : input;
}

function buildEditedReply(request: InputEditRequest): InputEdit {
  const original = replyArgumentsSchema.safeParse(request.input);

  if (!original.success) {
    return { status: 'refused', reason: 'mail_unreadable' };
  }

  if (request.mail.subject !== undefined) {
    return { status: 'refused', reason: 'mail_reply_subject' };
  }

  const text = request.mail.text ?? original.data.text;

  if (text === original.data.text) {
    return { status: 'unchanged' };
  }

  const edited = { ...dropHTML(request.input, true), text, edited: { subject: false, text: true } };

  return replyArgumentsSchema.safeParse(edited).success
    ? { status: 'edited', input: edited }
    : { status: 'refused', reason: 'mail_edit_invalid' };
}
