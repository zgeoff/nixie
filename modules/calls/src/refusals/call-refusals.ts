import { match } from 'ts-pattern';
import { z } from 'zod';

// Every reason that an operation of calls gives.
export const CALL_REFUSALS = {
  notConnected: buildBareRefusal('not-connected'),
  callRunning: buildBareRefusal('call-running'),
  doNotDisturb: buildBareRefusal('do-not-disturb'),
  noBrowser: buildBareRefusal('no-browser'),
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
    .with({ kind: 'call-running' }, () => 'A call is already going on or ringing.')
    .with(
      { kind: 'do-not-disturb' },
      () => 'Do not disturb is on. Send a notice with notifications_send instead.',
    )
    .with(
      { kind: 'no-browser' },
      () => 'No browser has notices on, so nothing can ring. Send a message instead.',
    )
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
