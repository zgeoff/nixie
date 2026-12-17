import { readErrorStatus } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';

export type SendOutcome =
  | { readonly status: 'unanswered' }
  | { readonly status: 'refused'; readonly reason: string; readonly isHeld: boolean }
  | { readonly status: 'unknown'; readonly reason: string }
  | { readonly status: 'signed-out' };

// A send that nixie never answered is safe to repeat, because the same key posts once. An action
// that ended without posting stays until the owner acts, since a repeat gets the same answer. A send
// that nixie stopped after it began may have posted, so it never repeats on its own.
export function pickSendOutcome(error: unknown): SendOutcome {
  if (error instanceof ActionFailureError && error.result.kind === 'stopped') {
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
