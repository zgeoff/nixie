import type { ReadTx } from '@heynixie/kernel';
import { readLimits } from '../settings/read-limits.ts';
import type { PaidTool, Room, SpendingScope } from '../types.ts';
import { pickRoom } from './pick-room.ts';
import { readUsed } from './read-used.ts';

// An allowance that can't be read would let the tool spend past what the user set, so there is no
// room until the user sets one again.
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

  if (!limits.isKnown) {
    return UNKNOWN;
  }

  const used = await readUsed(tx, tool.tool, amount.today);

  return pickRoom({ today: amount.today, limits: limits.limitsOf(tool), used }, amount.micros);
}
