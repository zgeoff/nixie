import type { TurnPreview } from './types.ts';

export function clearText(turn: TurnPreview): TurnPreview {
  return { turnID: turn.turnID, calls: turn.calls, text: '' };
}
