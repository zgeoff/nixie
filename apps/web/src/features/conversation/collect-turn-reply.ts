import type { ReplyPreview, TurnPreview } from './types.ts';

// The reply that the turn is writing, or none before its first words.
export function collectTurnReply(turn: TurnPreview | null): readonly ReplyPreview[] {
  return turn?.messageID === undefined || turn.text.trim() === ''
    ? []
    : [{ messageID: turn.messageID, text: turn.text }];
}
