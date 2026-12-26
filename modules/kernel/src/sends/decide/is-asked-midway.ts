import type { SendRow } from '../types.ts';

// Whether the latest attempt asked the user after it may have changed something, so its probe goes
// before the attempt that their answer allows.
export function isAskedMidway(
  row: Pick<SendRow, 'asked_midway_at_ms' | 'held_by' | 'last_attempt_at_ms'>,
): boolean {
  return (
    row.held_by === 'attempt' &&
    row.asked_midway_at_ms !== null &&
    row.asked_midway_at_ms >= (row.last_attempt_at_ms ?? 0)
  );
}
