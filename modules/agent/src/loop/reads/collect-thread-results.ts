import type { CallRecords } from './collect-calls.ts';

// One result that the assistant may read back.
export interface ThreadResult {
  readonly call: CallRecords;
  readonly actionID: string;
}

// The results that an action gave, newest first. Any other holds only words of the loop's own, as a
// call does whose outcome nobody knows.
export function collectThreadResults(calls: readonly CallRecords[]): readonly ThreadResult[] {
  return calls
    .flatMap((call) => {
      const actionID = call.ended?.actionID;

      return actionID === undefined || call.ended?.outcome === 'unknown'
        ? []
        : [{ call, actionID }];
    })
    .toReversed();
}
