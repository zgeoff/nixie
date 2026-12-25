import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { DRAFT_SUBJECT_TYPE } from '../constants.ts';
import { optionalAccountID } from '../reads/optional-account-id.ts';
import { buildSendOperation } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';

const sendDraftInput = z.strictObject({
  draftID: field
    .id(DRAFT_SUBJECT_TYPE)
    .describe('The ID of the draft, as gmail_draft returned it, such as gdr_8s1d.'),
  accountID: optionalAccountID,
});

export function buildMailSendDraft(deps: SendDeps) {
  return buildSendOperation(deps, {
    toolName: 'gmail_send_draft',
    description:
      "Sends a draft of {{ owner.name }}'s Gmail to the people it names, and removes the draft. Use it once {{ owner.name }} is happy with the draft. A draft that changed in Gmail since you last read it is not sent, so read it again with gmail_read first. The result holds the sent message and its thread. An answer to it doesn't wake you.",
    input: sendDraftInput,
    content: [],
    toAsk: (input) => ({ kind: 'draft', draftID: input.draftID }),
    pickReplyWake: null,
    card: { verb: 'send', edits: [] },
  });
}
