import { FIRST_AFTER_MS, NEXT_AFTER_MS } from './constants.ts';
import type { OpenTurn, TurnStart } from './types.ts';

export interface LineFacts {
  readonly nowMs: number;
  readonly start: TurnStart;
  readonly lastForgetSeq: number;

  // Whether a card of the thread waits for the user.
  readonly hasCard: boolean;
  readonly turn: Pick<OpenTurn, 'changes' | 'askedChanges'> & { readonly isAsking: boolean };

  // When the thread last asked for a line, in this turn or the one before, or null.
  readonly askedAtMs: number | null;
}

// stay-quiet: show no line for the rest of the turn. clear: show none for now. wait: leave the line as
// it is, and look again at untilMs, or null when only new work can change it.
export type LineStep =
  | { readonly kind: 'stay-quiet' }
  | { readonly kind: 'clear' }
  | { readonly kind: 'ask' }
  | { readonly kind: 'wait'; readonly untilMs: number | null };

// What to do about the line of a turn that somebody watches and that used a tool.
export function pickLineStep(facts: LineFacts): LineStep {
  const turn = facts.turn;

  if (facts.lastForgetSeq > facts.start.seq) {
    return { kind: 'stay-quiet' };
  }

  if (facts.hasCard) {
    return { kind: 'clear' };
  }

  if (turn.isAsking || turn.changes === turn.askedChanges) {
    return { kind: 'wait', untilMs: null };
  }

  const nextAtMs = facts.askedAtMs === null ? 0 : facts.askedAtMs + NEXT_AFTER_MS;
  const dueAtMs = Math.max(facts.start.atMs + FIRST_AFTER_MS, nextAtMs);

  return facts.nowMs < dueAtMs ? { kind: 'wait', untilMs: dueAtMs } : { kind: 'ask' };
}
