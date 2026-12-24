import type { AskChoice, ChoiceSpec, UnknownSendChoice } from '../types.ts';

// The name the send worker's failures show under, beside the workers' names.
export const SEND_WORKER = 'kernel.sends';

// The waits after a try that failed: 30 s, then 4 times longer, and 30 min from then on.
export const retryDelaysMs: readonly number[] = [30_000, 120_000, 480_000, 1_800_000];

// How long after an attempt ended its probe starts, unless the send says how long its service takes.
export const defaultSettlesWithinMs = 60_000;
export const defaultTimeLimitMs = 60_000;

// How long an attempt gets to wind up after its signal aborts, before nixie records it as unknown and
// frees its lane.
export const abortGraceMs = 5000;
export const defaultTries = 5;
export const defaultLaneSize = 4;
export const tooLateReason = 'the time to send it had passed';

// The soonest a service that is still working is asked again.
export const soonestLookMs = 1000;

// The 3rd unknown outcome in a row goes to the owner.
export const unknownStreakLimit = 3;

export const unknownSendChoices: readonly ChoiceSpec<UnknownSendChoice>[] = [
  { choice: 'retry', label: 'Send it again' },
  { choice: 'happened', label: 'It happened' },
  { choice: 'drop', label: 'Drop it' },
];

// For an attempt that asked the user with NeedsUserError: what they fill in goes to the next attempt.
export const askChoices: readonly ChoiceSpec<AskChoice>[] = [
  { choice: 'approve', label: 'Answer', takesEdits: true },
  { choice: 'reject', label: 'Reject' },
];

// The send's intent was committed with its action, so any other attempt question takes no edits.
export const attemptChoices: readonly ChoiceSpec<AskChoice>[] = [
  { choice: 'approve', label: 'Approve' },
  { choice: 'reject', label: 'Reject' },
];

// An operation sends at most once in an action, so every send holds the first place among its
// action's sends.
export const onlySendPlace = 0;

// How long a late notice waits for a caller that was still waiting when its send ended. A caller
// that died or gave up in between hears it then.
export const callerGraceMs = 5000;
export const failedWorkBackoffMs = 30_000;

// The worker wakes on every commit that makes a send due; this bounds a lost wake.
export const idleSleepMs = 60_000;
