import type { SendRow } from './types.ts';

// True when no attempt started, or each one was refused, so the send had no effect anywhere and the
// kernel may end it on a stop, a forget or a closed question.
export function hasOnlyRefusals(row: Pick<SendRow, 'attempts' | 'refused_count'>): boolean {
  return row.refused_count === row.attempts;
}
