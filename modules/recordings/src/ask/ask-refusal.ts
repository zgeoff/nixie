import { match } from 'ts-pattern';
import { z } from 'zod';
import { MOST_RECORDING_SECONDS } from '../constants.ts';
import { formatClockTime } from '../range/format-clock-time.ts';
import type { NoRoom } from '../types.ts';

export const ASK_REFUSAL = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-connected') }),
  z.object({ kind: z.literal('no-file') }),
  z.object({ kind: z.literal('unreadable') }),
  z.object({ kind: z.literal('too-long') }),
  z.object({ kind: z.literal('outside-file'), durationMs: z.int() }),
  z.object({ kind: z.literal('to-before-from') }),
  z.object({
    kind: z.literal('no-room'),
    period: z.enum(['day', 'week', 'month']),
    resetsOn: z.string().nullable(),
  }),
]);

export type AskRefusal = z.infer<typeof ASK_REFUSAL>;

export function describeAskRefusal(refusal: AskRefusal): string {
  return match(refusal)
    .with(
      { kind: 'not-connected' },
      () => "nixie can't listen to recordings until a key is pasted on the Recordings page.",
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
    .with({ kind: 'no-room' }, formatNoRoom)
    .exhaustive();
}

function formatNoRoom(room: NoRoom): string {
  if (room.resetsOn === null) {
    return "Listening to recordings has stopped, and a new day won't start it again. The Spending page says why and what to do.";
  }

  const used = room.period === 'day' ? "today's allowance" : `its allowance for the ${room.period}`;

  return `Listening to recordings has used ${used}. It works again on ${room.resetsOn}.`;
}
