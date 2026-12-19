import type { AskChoice, ChoiceSpec, RefusedSendChoice, UnknownSendChoice } from '../types.ts';

// v1's schedule after a refusal that can clear: 30 s, then 4 times longer, at most 30 min. The 5th
// refused attempt asks the owner.
export const retryDelaysMs: readonly number[] = [30_000, 120_000, 480_000, 1_800_000];

// A probe that finds nothing is trusted only once this long has passed since the attempt started,
// unless the send says how long its service takes.
export const defaultSettlesWithinMs = 60_000;

// v1 brings the 3rd unknown outcome in a row to the owner.
export const unknownStreakLimit = 3;

export const unknownSendChoices: readonly ChoiceSpec<UnknownSendChoice>[] = [
  { choice: 'retry', label: 'Send it again' },
  { choice: 'happened', label: 'It happened' },
  { choice: 'drop', label: 'Drop it' },
];

// Nothing went out when the service kept turning the send down, so there is nothing to confirm.
export const refusedSendChoices: readonly ChoiceSpec<RefusedSendChoice>[] = [
  { choice: 'retry', label: 'Try again' },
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

export const maxRunningSends = 8;

// An operation sends at most once in an action, so every send holds the first place among its
// action's sends.
export const onlySendPlace = 0;

// How long a late notice waits for a caller that was still waiting when its send ended. A caller
// that died or gave up in between hears it then.
export const callerGraceMs = 5000;
export const failedWorkBackoffMs = 30_000;

// The worker wakes on every commit that makes a send due; this bounds a lost wake.
export const idleSleepMs = 60_000;
