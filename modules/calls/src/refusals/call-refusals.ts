import { match } from 'ts-pattern';
import { z } from 'zod';
import { formatNoRoom } from './format-no-room.ts';

// Every reason that an operation of calls gives.
export const CALL_REFUSALS = {
  notConnected: buildBareRefusal('not-connected'),
  noPrice: buildBareRefusal('no-price'),
  callRunning: buildBareRefusal('call-running'),
  noRoom: z.object({
    kind: z.literal('no-room'),
    period: z.enum(['day', 'week', 'month']),
    resetsOn: z.string().nullable(),

    // The user's date as it refused, such as 2026-11-04.
    today: z.string(),
  }),
  doNotDisturb: buildBareRefusal('do-not-disturb'),
  quietHours: buildBareRefusal('quiet-hours'),
  noBrowser: buildBareRefusal('no-browser'),
  tooMany: z.object({ kind: z.literal('too-many'), most: z.int() }),
  notFound: buildBareRefusal('not-found'),
  ringOver: buildBareRefusal('ring-over'),
  answered: buildBareRefusal('answered'),
  locked: buildBareRefusal('locked'),
  otherTab: buildBareRefusal('other-tab'),
  ended: buildBareRefusal('ended'),
  noVoice: buildBareRefusal('no-voice'),
} as const;

type Refusals = typeof CALL_REFUSALS;

export type CallRefusal = {
  readonly [Key in keyof Refusals]: z.infer<Refusals[Key]>;
}[keyof Refusals];

export function describeCallRefusal(refusal: CallRefusal): string {
  return match(refusal)
    .with(
      { kind: 'not-connected' },
      () => "nixie can't make calls until a key is pasted on the Calls page.",
    )
    .with(
      { kind: 'no-price' },
      () => 'No call starts until the Calls page says what a minute costs.',
    )
    .with({ kind: 'call-running' }, () => 'A call is already going on or ringing.')
    .with({ kind: 'no-room' }, formatNoRoom)
    .with({ kind: 'do-not-disturb' }, () => 'Do not disturb is on. Send a message instead.')
    .with({ kind: 'quiet-hours' }, () => 'It is within the quiet hours. Send a message instead.')
    .with(
      { kind: 'no-browser' },
      () => 'No browser has notifications on, so nothing can ring. Send a message instead.',
    )
    .with({ kind: 'too-many' }, (many) => {
      const count = many.most === 1 ? 'once' : `${String(many.most)} times`;

      return `You rang ${count} in the last hour, the most you can in an hour. Send a message instead.`;
    })
    .with({ kind: 'not-found' }, () => 'There is no such call.')
    .with({ kind: 'ring-over' }, () => 'This ring is over.')
    .with({ kind: 'answered' }, () => 'This call was answered already.')
    .with({ kind: 'locked' }, () => 'Unlock this browser first. It carries no live call.')
    .with({ kind: 'other-tab' }, () => 'Another tab or browser carries this call.')
    .with({ kind: 'ended' }, () => 'This call has ended.')
    .with({ kind: 'no-voice' }, () => 'The speech service has no such voice.')
    .exhaustive();
}

function buildBareRefusal<const Kind extends string>(kind: Kind) {
  return z.object({ kind: z.literal(kind) });
}
