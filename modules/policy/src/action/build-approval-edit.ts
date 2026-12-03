import type { JSONObject } from '@heynixie/log/records';
import type { ProposalRefusal } from '@heynixie/proposals';
import type { ProposedFields } from './find-erasable';
import { toJSONObject } from './find-erasable';
import type { ActionHandlerDeps } from './make-action-proposal-handler';
import type { QueueRequest } from './queue-action';
import { buildProposedHash } from './queue-action';

export type ApprovalEdit =
  | { readonly status: 'unchanged' }
  | {
      readonly status: 'edited';

      // the call's input as the user edited it, which the action queues
      readonly input: JSONObject;
      readonly actionHash: string;
    }
  | { readonly status: 'refused'; readonly refusal: ProposalRefusal };

// What an approval's edit does to the call. The proposal's hash stays that of the call as the card
// showed it. The edit's own hash goes on the answer's record, and the queue holds the edited input.
export function buildApprovalEdit(
  deps: Pick<ActionHandlerDeps, 'buildEditedInput'>,
  request: QueueRequest,
  erasable: ProposedFields,
  mail: { readonly subject?: string | undefined; readonly text?: string | undefined } | undefined,
): ApprovalEdit {
  if (mail === undefined) {
    return { status: 'unchanged' };
  }

  // a card that reopens a queued action releases that action as it was queued
  if (request.payload.actionID !== undefined) {
    return refuse('mail_edit_held');
  }

  const edit = deps.buildEditedInput?.({
    tool: request.payload.tool,
    input: toJSONObject(erasable.input),
    mail,
  }) ?? { status: 'none' };

  if (edit.status === 'none') {
    return refuse('mail_not_editable');
  }

  if (edit.status === 'refused') {
    return refuse(edit.reason);
  }

  if (edit.status === 'unchanged') {
    return { status: 'unchanged' };
  }

  return {
    status: 'edited',
    input: edit.input,
    actionHash: buildProposedHash(request.payload, erasable, edit.input),
  };
}

function refuse(reason: string): ApprovalEdit {
  return { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason } };
}
