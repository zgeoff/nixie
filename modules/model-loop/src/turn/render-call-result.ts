import type { CallResult } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { CallOutcome } from '../types.ts';

export interface RenderedResult {
  readonly outcome: CallOutcome;
  readonly isError: boolean;
  readonly text: string;
  readonly holdID?: string;
}

// The result the model reads for one call. A held call tells the model it waits for the owner and
// gives it nothing more, so it never claims the action ran.
export function renderCallResult(operation: string, result: CallResult<unknown>): RenderedResult {
  return match(result)
    .returnType<RenderedResult>()
    .with({ kind: 'done' }, (done) => ({
      outcome: 'done',
      isError: false,
      text: done.value === undefined ? 'Done.' : JSON.stringify(done.value),
    }))
    .with({ kind: 'held' }, (held) => ({
      outcome: 'held',
      isError: false,
      holdID: held.holdID,
      text: `This call has not run. It waits for the owner's approval, because ${held.reason}. Tell the owner what you asked to do; if they approve it, it runs then.`,
    }))
    .with({ kind: 'denied' }, (denied) => ({
      outcome: 'denied',
      isError: true,
      text: `The owner's rules refuse this call: ${denied.reason}`,
    }))
    .with({ kind: 'invalid' }, (invalid) => ({
      outcome: 'invalid',
      isError: true,
      text: `The input was refused: ${invalid.issue}`,
    }))
    .with({ kind: 'out-of-scope' }, () => ({
      outcome: 'denied',
      isError: true,
      text: `You may not call ${operation}.`,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      outcome: 'failed',
      isError: true,
      text: `The call failed: ${failed.reason}`,
    }))
    .with({ kind: 'stopped' }, () => ({
      outcome: 'stopped',
      isError: true,
      text: 'nixie is stopping, so the call did not run.',
    }))
    .exhaustive();
}

export const UNKNOWN_RESULT_TEXT =
  'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.';
