import type { TaskActionState } from '@heynixie/actions';
import type { SharedProposal } from '@heynixie/proposals';
import { match } from 'ts-pattern';

export interface TaskState {
  readonly proposals: readonly Pick<SharedProposal, 'shortID' | 'family' | 'state'>[];
  readonly actions: readonly TaskActionState[];
}

// The task's pending proposals, approvals and action outcomes, as the stores hold them. An action
// whose outcome is unknown never reads as done.
export function renderTaskState(state: TaskState, ownerName: string | null): string | null {
  if (state.proposals.length === 0 && state.actions.length === 0) {
    return null;
  }

  const owner = ownerName ?? 'the owner';

  const proposals = state.proposals.map(
    (proposal) =>
      `- proposal ${proposal.shortID} (${proposal.family}): ${renderProposalState(proposal.state, owner)}`,
  );

  const actions = state.actions.map(
    (action) => `- action ${action.id} (${action.tool}): ${renderActionStatus(action.status)}`,
  );

  return [
    'This is where the task stands in nixie’s records, which a summary may have lost.',
    ...(proposals.length === 0 ? [] : ['Proposals:', ...proposals]),
    ...(actions.length === 0 ? [] : ['Actions:', ...actions]),
  ].join('\n');
}

function renderProposalState(state: SharedProposal['state'], owner: string): string {
  return match(state)
    .with('approved', () => `approved by ${owner}`)
    .with('declined', () => `declined by ${owner}, so do not act on it`)
    .with('lapsed', () => 'lapsed with no answer, so do not act on it')
    .with('withdrawn', () => 'withdrawn, so do not act on it')
    .with(
      'pending',
      'deferred',
      () => `still waiting for ${owner}’s answer, so do not act as if it were approved`,
    )
    .exhaustive();
}

function renderActionStatus(status: TaskActionState['status']): string {
  return match(status)
    .with('pending', () => 'queued, and not finished yet')
    .with('done', () => 'done')
    .with('failed', () => 'failed')
    .with('cancelled', () => 'cancelled, because the task was stopped before it ran')
    .with(
      'unknown',
      () =>
        'unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    )
    .exhaustive();
}
