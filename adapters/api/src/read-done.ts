// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { CallResult } from '@heynixie/core';
import { match } from 'ts-pattern';

interface ErrorData<Data> {
  readonly data: Data;
}

export interface CallErrors {
  readonly HELD: (options: ErrorData<{ holdID: string; reason: string }>) => Error;
  readonly DENIED: (options: ErrorData<{ reason: string }>) => Error;
  readonly INVALID: (options: ErrorData<{ issue: string }>) => Error;
  readonly STOPPED: () => Error;
}

// The value of a done call. Every other answer becomes the error the contract declares for it. A
// call out of the grant or a failed run is nixie's own fault, so it answers 500 with no detail.
export function readDone(result: CallResult<unknown>, errors: CallErrors): unknown {
  return match(result)
    .with({ kind: 'done' }, (done) => done.value)
    .with({ kind: 'held' }, (held) => {
      throw errors.HELD({ data: { holdID: held.holdID, reason: held.reason } });
    })
    .with({ kind: 'denied' }, (denied) => {
      throw errors.DENIED({ data: { reason: denied.reason } });
    })
    .with({ kind: 'invalid' }, (invalid) => {
      throw errors.INVALID({ data: { issue: invalid.issue } });
    })
    .with({ kind: 'stopped' }, () => {
      throw errors.STOPPED();
    })
    .with({ kind: 'out-of-scope' }, (outOfScope) => {
      throw new Error(`the owner's grant leaves out ${outOfScope.operation}`);
    })
    .with({ kind: 'failed' }, (failed) => {
      throw new Error(`the call failed: ${failed.reason}`);
    })
    .exhaustive();
}
