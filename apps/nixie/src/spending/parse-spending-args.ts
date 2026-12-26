import { parseArgs } from 'node:util';
import type { HostAction } from '@heynixie/contract/host';
import { isOneOf } from '@zgeoff/std';

const PERIODS = ['day', 'week', 'month'] as const;

// Reads the flags after spending: none for the totals, or --charges <tool> with an optional
// --period, which is the day. Returns null on a usage mistake, which is any other flag or word.
export function parseSpendingArgs(args: readonly string[]): HostAction | null {
  try {
    const read = parseArgs({
      args: [...args],
      options: { charges: { type: 'string' }, period: { type: 'string' } },
    }).values;

    const tool = read.charges;
    const period = read.period ?? 'day';

    if (tool === undefined) {
      return read.period === undefined ? { operation: 'spending.read', input: {} } : null;
    }

    return tool === '' || !isOneOf(period, PERIODS)
      ? null
      : { operation: 'spending.list-charges', input: { tool, period } };
  } catch {
    return null;
  }
}
