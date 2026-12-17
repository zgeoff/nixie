import type { Message } from '../types.ts';
import type { EndedTurn, TurnPreview } from './apply-live-event.ts';

export interface WorkingState {
  readonly messages: readonly Message[];
  readonly turn: TurnPreview | null;
  readonly endedTurns: readonly EndedTurn[];
  readonly hasPendingSend: boolean;

  // the newest message this tab sent, which nixie may not have answered yet
  readonly sentMessageID: string | null;
}

// nixie works while a turn runs, while a send is on its way, and while a message this tab sent
// waits for a turn to end after it. A message sent before the page loaded never shows as waiting,
// because nothing on the page could say when its turn ended.
export function isWorking(state: WorkingState): boolean {
  if (state.turn !== null || state.hasPendingSend) {
    return true;
  }

  if (state.sentMessageID === null) {
    return false;
  }

  const ids = state.messages.map((message) => message.messageID);
  const sentAt = ids.indexOf(state.sentMessageID);

  if (sentAt === -1) {
    return true;
  }

  const isAnswered = state.messages
    .slice(sentAt + 1)
    .some((message) => message.from === 'assistant');

  const hasEnded = state.endedTurns.some(
    (ended) => ended.afterMessageID !== null && ids.indexOf(ended.afterMessageID) >= sentAt,
  );

  return !isAnswered && !hasEnded;
}
