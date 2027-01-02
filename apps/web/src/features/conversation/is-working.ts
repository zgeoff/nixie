import type { Message, TurnPreview } from './types.ts';

export interface WorkingState {
  readonly messages: readonly Message[];
  readonly turn: TurnPreview | null;
  readonly hasPendingSend: boolean;

  // the newest message this tab sent since the stream opened, which nixie may not have answered yet
  readonly sentMessageID: string | null;
  readonly youID: string;

  // a pause holds the thread, so what you send waits
  readonly isPaused: boolean;
}

// nixie works while a turn runs, while a send is on its way, and while a message this tab sent waits
// for its reply. Under a pause it works only on the turn that the pause lets finish.
export function isWorking(state: WorkingState): boolean {
  if (state.turn !== null) {
    return true;
  }

  if (state.isPaused) {
    return false;
  }

  if (state.hasPendingSend) {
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
    .some((message) => message.author.kind !== 'actor' || message.author.actorID !== state.youID);

  return !isAnswered;
}
