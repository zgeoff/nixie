import { match } from 'ts-pattern';
import { z } from 'zod';
import { MOST_RECORDING_SECONDS } from '../constants.ts';
import { formatClockTime } from '../range/format-clock-time.ts';

export const listenerProblem = z.object({ kind: z.string(), message: z.string() });

export const ASK_REFUSAL = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-connected'), unavailable: listenerProblem.optional() }),
  z.object({ kind: z.literal('no-file') }),
  z.object({ kind: z.literal('unreadable') }),
  z.object({ kind: z.literal('too-long') }),
  z.object({ kind: z.literal('outside-file'), durationMs: z.int() }),
  z.object({ kind: z.literal('to-before-from') }),
]);

export type AskRefusal = z.infer<typeof ASK_REFUSAL>;

export function describeAskRefusal(refusal: AskRefusal): string {
  return match(refusal)
    .with(
      { kind: 'not-connected' },
      (blocked) =>
        blocked.unavailable?.message ??
        'Choose a model account and allow it to listen to recordings.',
    )
    .with({ kind: 'no-file' }, () => 'This recording is no longer here.')
    .with(
      { kind: 'unreadable' },
      () => "nixie can't tell how long this recording is, so it can't listen to it.",
    )
    .with(
      { kind: 'too-long' },
      () =>
        `This recording is longer than ${String(MOST_RECORDING_SECONDS / 60)} minutes, the most that nixie listens to.`,
    )
    .with(
      { kind: 'outside-file' },
      (refused) =>
        `from and to must lie inside the recording, which is ${formatClockTime(Math.ceil(refused.durationMs / 1000))} long.`,
    )
    .with({ kind: 'to-before-from' }, () => 'to must come after from.')
    .exhaustive();
}
