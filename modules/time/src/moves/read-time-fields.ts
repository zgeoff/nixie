import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { buildTimeReading } from '../build-time-reading.ts';
import { readTimerRow } from '../state/read-timer-row.ts';
import type { TimeScope } from '../types.ts';
import type { MovePorts } from './types.ts';

// The next time of a wait, as the user reads it before it moves, or nothing for a wait with none.
export async function readTimeFields(
  tx: ReadTx<TimeScope>,
  ports: MovePorts,
  waitID: string,
): Promise<DescriptionField[]> {
  const row = await readTimerRow(tx, waitID);

  const [nextAtMs] = row === undefined ? [] : await ports.due.readNext(tx.wired, row.timer_key, 1);

  if (nextAtMs === undefined) {
    return [];
  }

  const zone = await ports.readZone(tx.wired);

  return [{ label: 'Next time', value: buildTimeReading(nextAtMs, zone).local }];
}
