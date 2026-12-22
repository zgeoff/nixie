import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CUT_ACTION_TEXT, FORGOTTEN_ACTION_TEXT } from '../constants.ts';

// v1's family for an action that waits for the user's answer. Its other families had proposals of
// their own, and here the user is asked only about actions.
const PROPOSAL_FAMILY = 'action';

// What one action of the turn became.
export interface KeptAction {
  readonly operation: string;
  readonly result: ActionResult;

  // The ID a model reads for the action, or null when it has none.
  readonly shortID: string | null;

  // The short ID of the question that the user was asked first, or null when none was.
  readonly questionShortID: string | null;
}

// v1's block of where a cut turn's own proposals and actions stand, or null when it has none. An
// action whose outcome is unknown never reads as done.
export function renderTaskState(kept: readonly KeptAction[], ownerName: string): string | null {
  const proposals = kept.flatMap((action) => {
    const state = renderProposalState(action, ownerName);
    const shortID = action.questionShortID ?? action.shortID;

    return state === null ? [] : [`- proposal ${toLabel(shortID, PROPOSAL_FAMILY)}: ${state}`];
  });

  const actions = kept.flatMap((action) => {
    const status = renderActionStatus(action.result);

    return status === null
      ? []
      : [`- action ${toLabel(action.shortID, action.operation)}: ${status}`];
  });

  if (proposals.length === 0 && actions.length === 0) {
    return null;
  }

  return [
    'This is where the task stands in nixie’s records, which a summary may have lost.',
    ...(proposals.length === 0 ? [] : ['Proposals:', ...proposals]),
    ...(actions.length === 0 ? [] : ['Actions:', ...actions]),
  ].join('\n');
}

function renderProposalState(action: KeptAction, owner: string): string | null {
  return (
    match(action.result)
      .returnType<string | null>()
      .with(
        { kind: 'asked' },
        () => `still waiting for ${owner}’s answer, so do not act as if it were approved`,
      )
      .with({ kind: 'rejected' }, () => `declined by ${owner}, so do not act on it`)
      .with({ kind: 'expired' }, () => 'lapsed with no answer, so do not act on it')
      .with({ kind: 'withdrawn' }, () => 'withdrawn, so do not act on it')

      // A forget took the record of the action, and with it whether the user approved.
      .with({ kind: 'failed', reason: FORGOTTEN_ACTION_TEXT }, () => null)
      .otherwise(() => (action.questionShortID === null ? null : `approved by ${owner}`))
  );
}

function toLabel(shortID: string | null, name: string): string {
  return shortID === null ? `(${name})` : `${shortID} (${name})`;
}

const FAILED = 'failed';
const CANCELLED = 'cancelled, because the task was stopped before it ran';

const UNKNOWN =
  'unknown: it may or may not have happened, so do not report it as done and do not repeat it';

function renderActionStatus(result: ActionResult): string | null {
  return match(result)
    .returnType<string | null>()
    .with({ kind: 'done' }, () => 'done')
    .with({ kind: 'sending' }, () => 'queued, and not finished yet')
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome.kind)
        .with('done', () => 'done')
        .with('failed', () => FAILED)
        .with('abandoned', () => CANCELLED)
        .with('unknown', () => UNKNOWN)
        .exhaustive(),
    )
    .with({ kind: 'failed', reason: CUT_ACTION_TEXT }, () => UNKNOWN)
    .with({ kind: 'failed' }, { kind: 'denied' }, { kind: 'refused' }, () => FAILED)
    .with({ kind: 'revoked' }, { kind: 'stopped' }, () => CANCELLED)
    .otherwise(() => null);
}
