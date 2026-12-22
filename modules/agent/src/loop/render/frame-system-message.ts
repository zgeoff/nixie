import { formatTurnGaps } from './format-turn-gaps.ts';
import type { TurnGaps } from './format-turn-gaps.ts';

// v1's element for text nixie writes into a turn, such as a summary or a delivered notice. The
// random ID only stops the body from closing the element early; the system prompt's position rule
// tells the model which elements come from nixie.
export interface SystemMessage {
  readonly type: string;
  readonly blockID: string;
  readonly at: string;
  readonly gaps?: TurnGaps;
  readonly body: string;
}

export function frameSystemMessage(message: SystemMessage): string {
  return [
    `<system-message type="${message.type}" id="${message.blockID}" at="${message.at}"${formatTurnGaps(message.gaps ?? {})}>`,
    message.body,
    `</system-message id="${message.blockID}">`,
  ].join('\n');
}
