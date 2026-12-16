import type { WriteTx } from '@heynixie/core';
import type { TimerRow } from '../types.ts';
import { parseTimerRow } from './parse-timer-row.ts';

// Takes a transaction or a projection's SQL handle: both read the same way.
export function readTimer(reader: Pick<WriteTx, 'get'>, key: string): TimerRow | undefined {
  const row = reader.get('SELECT * FROM scheduling_timers WHERE key = ?', key);

  return row === undefined ? undefined : parseTimerRow(row);
}
