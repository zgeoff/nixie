import { P, match } from 'ts-pattern';
import { ActionFailureError } from '../../../system/act/action-failure-error.ts';
import { describeUnfinished } from '../../../system/errors/describe-request-error.ts';
import { pickField } from '../../../system/utils/pick-field.ts';

export const RING_OVER = 'This call is no longer ringing. Another device answered it, or it ended.';
const FAILED = 'The call did not start. Try again.';

// Why a call did not start or an answer did not count, and what you can do about it.
export function describeStartError(error: unknown): string {
  if (!(error instanceof ActionFailureError)) {
    return FAILED;
  }

  const result = error.result;

  if (result.kind !== 'refused') {
    return result.kind === 'denied' || result.kind === 'asked'
      ? describeUnfinished(result)
      : FAILED;
  }

  const sentence = result.sentence ?? '';

  return match(pickField(result.refusal, 'kind'))
    .with('not-connected', () =>
      sentence === '' ? 'Choose an account and allow live speech in Call settings.' : sentence,
    )
    .with('call-running', () => 'A call is already running.')
    .with(P.union('ring-over', 'not-found'), () => RING_OVER)
    .otherwise(() => describeUnfinished(result));
}
