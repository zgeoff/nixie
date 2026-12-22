import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CUT_ACTION_TEXT } from '../constants.ts';

// What one action of the turn became.
export interface KeptAction {
  readonly operation: string;
  readonly result: ActionResult;

  // The ID a model reads for the action, or null when it has none.
  readonly shortID: string | null;
}

// v1's block of where a cut turn's own proposals and actions stand, or null when it has none. An
// action whose outcome is unknown never reads as done.
export function renderTaskState(kept: readonly KeptAction[], ownerName: string): string | null {
  const proposals = kept.flatMap((action) => {
    const state = renderProposalState(action.result, ownerName);

    return state === null ? [] : [`- proposal ${toLabel(action, 'action')}: ${state}`];
  });

  const actions = kept.flatMap((action) => {
    const status = renderActionStatus(action.result);

    return status === null ? [] : [`- action ${toLabel(action, action.operation)}: ${status}`];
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

function renderProposalState(result: ActionResult, owner: string): string | null {
  return match(result.kind)
    .returnType<string | null>()
    .with(
      'asked',
      () => `still waiting for ${owner}’s answer, so do not act as if it were approved`,
    )
    .with('rejected', () => `declined by ${owner}, so do not act on it`)
    .with('expired', () => 'lapsed with no answer, so do not act on it')
    .with('withdrawn', () => 'withdrawn, so do not act on it')
    .otherwise(() => null);
}

function toLabel(action: KeptAction, name: string): string {
  return action.shortID === null ? `(${name})` : `${action.shortID} (${name})`;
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
