import type { UnsentMessage, UnsentState } from './types.ts';

export interface UnsentView {
  readonly sessionID: string;
  readonly nowMs: number;

  // the messages this page knows nixie has not begun to post, by ID
  readonly looked: ReadonlySet<string>;
}

const longestWaitMs = 120_000;

// Where a message stands for this session. One that another session wrote is held, because nixie may
// hold it already under an ID this session can't look up. So is one that grew old, once nixie said
// that it never came.
export function pickUnsentState(
  message: UnsentMessage,
  view: UnsentView,
): Exclude<UnsentState, 'sending' | 'sent'> {
  if (message.refusal !== null) {
    return message.refusal.kind;
  }

  if (message.sessionID !== view.sessionID) {
    return 'held';
  }

  const isOld = message.writtenAtMs === null || view.nowMs - message.writtenAtMs > longestWaitMs;

  return isOld && !message.isChosen && view.looked.has(message.clientActionID) ? 'held' : 'waiting';
}
