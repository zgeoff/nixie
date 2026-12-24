import type { ReadTx } from '@heynixie/kernel';
import { CHARGES_PROJECTION } from '../projections/charges-projection.ts';
import { readLimits } from '../settings/read-limits.ts';
import type { PaidTool, Room, SpendingScope } from '../types.ts';
import { pickRoom } from './pick-room.ts';
import { readUsed } from './read-used.ts';

// A total that misses charges, or an allowance that can't be read, would let the tool spend past what
// the user set, so there is no room until the user sets the allowance or nixie reads its log again.
const UNKNOWN: Room = { kind: 'no-room', period: 'day', resetsOn: null };

interface AskedAmount {
  readonly micros: number;
  readonly today: string;
}

// Whether a tool may charge the amount on a date, in each of its periods.
export async function readRoom(
  tx: ReadTx<SpendingScope>,
  tool: PaidTool,
  amount: AskedAmount,
): Promise<Room> {
  const limits = await readLimits(tx);
  const isWhole = await tx.readIsWhole([CHARGES_PROJECTION.name]);

  if (!limits.isKnown || !isWhole) {
    return UNKNOWN;
  }

  const used = await readUsed(tx, tool.tool, amount.today);

  return pickRoom({ today: amount.today, limits: limits.limitsOf(tool), used }, amount.micros);
}
