import { readErrorStatus } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { match } from 'ts-pattern';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { SendEndingError } from '../../system/act/send-ending-error.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';

export type SendOutcome =
  | { readonly status: 'unanswered' }
  | { readonly status: 'refused'; readonly reason: string; readonly isHeld: boolean }
  | { readonly status: 'unknown'; readonly reason: string }
  | { readonly status: 'signed-out' };

// A send that nixie never answered is safe to repeat, because the same key posts once. An action
// that ended without posting stays until the owner acts. A send that may have posted, or did,
// never repeats on its own.
export function pickSendOutcome(error: unknown): SendOutcome {
  if (isMaybePosted(error)) {
    return { status: 'unknown', reason: describeCallError(error) };
  }

  if (error instanceof ActionFailureError) {
    return {
      status: 'refused',
      reason: describeCallError(error),
      isHeld: error.result.kind === 'asked',
    };
  }

  if (error instanceof ORPCError && error.code === 'UNAUTHORIZED') {
    return { status: 'signed-out' };
  }

  const status = readErrorStatus(error);

  if (status === undefined || status >= 500 || status === 408 || status === 429) {
    return { status: 'unanswered' };
  }

  return { status: 'refused', reason: describeCallError(error), isHeld: false };
}

function isMaybePosted(error: unknown): boolean {
  if (error instanceof SendEndingError) {
    return true;
  }

  if (!(error instanceof ActionFailureError)) {
    return false;
  }

  return match(error.result)
    .with({ kind: 'stopped' }, () => true)
    .with({ kind: 'sent', outcome: { kind: 'unknown' } }, () => true)
    .with({ kind: 'sent', outcome: { kind: 'abandoned', mayHaveGone: true } }, () => true)
    .otherwise(() => false);
}
