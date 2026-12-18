import type { OperationName, OutputOf, ResultOf } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { P, match } from 'ts-pattern';
import type { UnfinishedResult } from '../types.ts';
import { ActionFailureError } from './action-failure-error.ts';

export type ActionEnding<Value> =
  | { readonly kind: 'ran'; readonly value: Value }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'unfinished'; readonly result: UnfinishedResult };

// The value of an action that ran. A stop before the action began throws the same error a 503
// throws, so reads retry and the session stays; every other ending throws its result, for the page
// to say what happened, and nothing retries it on its own.
export function readDone<Name extends OperationName>(
  operation: Name,
  result: ResultOf<Name>,
): OutputOf<Name> {
  return match(pickActionEnding<Name>(result))
    .with({ kind: 'ran' }, (ran) => ran.value)
    .with({ kind: 'stopped' }, () => {
      throw new ORPCError('STOPPED');
    })
    .with({ kind: 'unfinished' }, (unfinished) => {
      throw new ActionFailureError(operation, unfinished.result);
    })
    .exhaustive();
}

export function pickActionEnding<Name extends OperationName>(
  result: ResultOf<Name>,
): ActionEnding<OutputOf<Name>> {
  return match<ResultOf<Name>, ActionEnding<OutputOf<Name>>>(result)
    .with({ kind: 'done' }, (ran) => ({ kind: 'ran', value: ran.value }))
    .with({ kind: P.union('sending', 'sent') }, (sent) =>
      sent.value === undefined
        ? { kind: 'unfinished', result: sent }
        : { kind: 'ran', value: sent.value },
    )
    .with({ kind: 'stopped', hasBegun: false }, () => ({ kind: 'stopped' }))
    .with({ kind: 'stopped' }, () => ({
      kind: 'unfinished',
      result: { kind: 'stopped', hasBegun: true },
    }))
    .with(
      {
        kind: P.union(
          'asked',
          'denied',
          'invalid',
          'refused',
          'rejected',
          'withdrawn',
          'expired',
          'unreachable',
          'revoked',
          'failed',
        ),
      },
      (unfinished) => ({ kind: 'unfinished', result: unfinished }),
    )
    .exhaustive();
}
