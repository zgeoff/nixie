import { P, match } from 'ts-pattern';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { LiveEvent } from '../../system/types.ts';
import type { RetryWait } from './types.ts';

// The conversation's wait for its model after the event, or null for none. The stream tells of a wait
// that is still on right after it opens.
export function pickRetryWait(
  current: RetryWait | null,
  event: LiveEvent,
  threadID = CONVERSATION_THREAD_ID,
): RetryWait | null {
  if (event.kind === 'opened') {
    return null;
  }

  if (event.kind !== 'preview' || event.preview.threadID !== threadID) {
    return current;
  }

  return match(event.preview)
    .returnType<RetryWait | null>()
    .with({ kind: 'retry-wait' }, (wait) => ({ reason: wait.reason, nextAtMs: wait.nextAtMs }))
    .with({ kind: 'model-wait' }, (wait) => ({ waitsFor: wait.waitsFor }))
    .with({ kind: P.union('turn-started', 'retry-wait-ended', 'turn-ended') }, () => null)
    .otherwise(() => current);
}
