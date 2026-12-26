import type { CallRow } from '../types.ts';

interface Answering {
  readonly sessionID: string | null;
  readonly tabID: string;
  readonly nowMs: number;
}

// answer: the browser takes the call. move: another tab of the browser that answered takes it, before
// the call connected. repeat: the tab has the call already, as after an answer that got lost.
type Answer = 'answer' | 'move' | 'repeat' | 'ring-over';

// A ring whose time is up is over, even before its worker ends it as missed.
export function pickAnswer(
  call: Pick<CallRow, 'state' | 'session_id' | 'tab_id' | 'ring_ends_at_ms'>,
  by: Answering,
): Answer {
  if (call.state === 'ringing') {
    return by.nowMs < (call.ring_ends_at_ms ?? 0) ? 'answer' : 'ring-over';
  }

  if (call.state === 'ended' || call.session_id !== by.sessionID) {
    return 'ring-over';
  }

  if (call.tab_id === by.tabID) {
    return 'repeat';
  }

  return call.state === 'connecting' ? 'move' : 'ring-over';
}
