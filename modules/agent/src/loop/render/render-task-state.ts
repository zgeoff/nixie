import type { ActionResult } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { formatHeldBack } from '../../words/render/format-held-back.ts';
import { CUT_ACTION_TEXTS, LOST_RESULT_TEXTS } from '../constants.ts';

// The family of an action that waits for the user's answer.
const PROPOSAL_FAMILY = 'action';

// What one action of the turn became.
export interface KeptAction {
  // The name the model called it by.
  readonly tool: string;
  readonly result: ActionResult;

  // The ID a model reads for the action, or null when it has none.
  readonly shortID: string | null;

  // The short ID of the question that the user was asked first, or null when none was.
  readonly questionShortID: string | null;
}

// The block of where a cut turn's own proposals and actions stand, or null when it has none. An
// action whose outcome is unknown never reads as done.
export function renderTaskState(kept: readonly KeptAction[], ownerName: string): string | null {
  const proposals = kept.flatMap((action) => {
    const state = renderProposalState(action, ownerName);
    const shortID = action.questionShortID ?? action.shortID;

    return state === null ? [] : [`- proposal ${toLabel(shortID, PROPOSAL_FAMILY)}: ${state}`];
  });

  const actions = kept.flatMap((action) => {
    const status = renderActionStatus(action.result, ownerName);

    return status === null ? [] : [`- action ${toLabel(action.shortID, action.tool)}: ${status}`];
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
      .with({ kind: 'expired' }, () => `${owner} did not answer in time, so do not act on it`)
      .with({ kind: 'withdrawn' }, () => 'withdrawn, so do not act on it')

      // The result is gone, and with it whether the user approved.
      .with({ kind: 'failed', reason: P.union(...LOST_RESULT_TEXTS) }, () => null)

      // A question closes with a result of its own unless the user approved, so each of these came
      // after a yes.
      .with(
        { kind: 'done' },
        { kind: 'refused' },
        { kind: 'denied' },
        { kind: 'sending' },
        { kind: 'sent' },
        { kind: 'revoked' },
        { kind: 'failed' },
        () => (action.questionShortID === null ? null : `approved by ${owner}`),
      )
      .with(
        { kind: 'invalid' },
        { kind: 'unreachable' },
        { kind: 'stopped' },
        { kind: 'diverged' },
        () => null,
      )
      .exhaustive()
  );
}

function toLabel(shortID: string | null, name: string): string {
  return shortID === null ? `(${name})` : `${shortID} (${name})`;
}

const FAILED = 'failed';
const CANCELLED = 'cancelled, because the task was stopped before it ran';

const UNKNOWN =
  "nixie doesn't know whether it happened, so do not report it as done. Check before you do it again";

function renderActionStatus(result: ActionResult, owner: string): string | null {
  return match(result)
    .returnType<string | null>()
    .with({ kind: 'done' }, () => 'done')
    .with({ kind: 'sending' }, () => 'queued, and not finished yet')
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome)
        .with({ kind: 'done' }, () => 'done')
        .with({ mayHaveGone: true }, { kind: 'unknown' }, () => UNKNOWN)
        .with({ kind: 'failed' }, () => FAILED)
        .with({ kind: 'abandoned', by: 'owner' }, () => `cancelled, because ${owner} dropped it`)
        .with({ kind: 'abandoned', by: 'ruling' }, () => formatHeldBack(owner))
        .with(
          { kind: 'abandoned', by: 'forget' },
          () => 'cancelled, because something it was about was forgotten',
        )
        .with({ kind: 'abandoned', by: 'stop' }, () => CANCELLED)
        .exhaustive(),
    )
    .with({ kind: 'failed', reason: P.union(...CUT_ACTION_TEXTS) }, () => UNKNOWN)
    .with({ kind: 'failed' }, { kind: 'denied' }, { kind: 'refused' }, () => FAILED)
    .with({ kind: 'revoked' }, { kind: 'stopped' }, () => CANCELLED)
    .otherwise(() => null);
}
