import type { PastHold } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import type { ThreadStep, UnreadMessage } from './types.ts';

export interface HoldFacts extends Pick<ThreadStep, 'runsWhileHeld'> {
  // The holds lifted since the thread last read what came.
  readonly holds: readonly PastHold[];
  readonly records: readonly LoopRecord[];

  readonly turnID: string;

  // Those that waited as the turn took its own, whether or not it had room for them.
  readonly messages: readonly UnreadMessage[];
}

// The lifted holds that kept something from the thread: a message that waited, or the turn itself. The
// user knows what became of their own message, so it tells of no hold.
export function collectToldHolds(facts: HoldFacts): readonly PastHold[] {
  return facts.holds.filter((hold) => {
    if (hold.scope === 'all' && facts.runsWhileHeld === true) {
      return false;
    }

    const answersUser = hold.scope === 'all' && facts.runsWhileHeld === 'user';

    const isUnreadHeld = facts.messages.some(
      (message) =>
        message.wakesAtMs !== null &&
        message.text !== null &&
        !message.isFromUser &&
        (message.dueAtMs ?? message.wakesAtMs) < hold.untilMs,
    );

    return (
      isUnreadHeld ||
      facts.records.some((record) => isHeldInput(record, hold, answersUser, facts.turnID))
    );
  });
}

function isHeldInput(
  record: LoopRecord,
  hold: PastHold,
  answersUser: boolean,
  turnID: string,
): boolean {
  // The user's own message keeps no time that it woke the thread at.
  if (record.kind !== 'input' || record.wake || record.wokeAtMs === undefined) {
    return false;
  }

  // The user talked in the pause, and the thread read this with their words.
  if (answersUser) {
    return (
      record.wokeAtMs < hold.untilMs && record.atMs >= hold.sinceMs && record.atMs < hold.untilMs
    );
  }

  return record.atMs < hold.untilMs && record.turnID === turnID;
}
