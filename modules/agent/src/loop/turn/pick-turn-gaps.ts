import type { ThreadMessage } from '../../types.ts';
import type { TurnGaps } from '../render/format-turn-gaps.ts';
import type { LoopRecord } from '../state/types.ts';

// The gaps before a turn that a message starts, as v1 counted them: from the end of the last turn to
// now, and from the owner's last message to this one when it is theirs, or else to now. A delivered
// message has a type, and the owner's has none.
export function pickTurnGaps(
  records: readonly LoopRecord[],
  opening: Pick<ThreadMessage, 'from' | 'atMs'> | undefined,
  nowMs: number,
): TurnGaps {
  if (opening === undefined) {
    return {};
  }

  const ended = records.findLast((record) => record.kind === 'turn-ended');

  const written = records.findLast(
    (record) => record.kind === 'input' && !record.wake && record.messageType === undefined,
  );

  const ownerAtMs = written?.kind === 'input' && !written.wake ? written.sentAtMs : undefined;
  const untilMs = opening.from === 'owner' ? opening.atMs : nowMs;

  return {
    ...(ended === undefined ? {} : { sinceTurnMs: Math.max(0, nowMs - ended.atMs) }),
    ...(ownerAtMs === undefined ? {} : { sinceOwnerMs: Math.max(0, untilMs - ownerAtMs) }),
  };
}
