import type { WiredRead } from '@heynixie/kernel';
import type { WaitingItem, WaitingRead, WaitingSource } from '../types.ts';

// All that waits, and the earliest time that an answer changes with no event.
export async function readSources(
  wired: WiredRead,
  sources: readonly WaitingSource[],
): Promise<WaitingRead> {
  const items: WaitingItem[] = [];
  const times: number[] = [];

  for (const source of sources) {
    const read = await source.read(wired);

    items.push(...read.items);
    times.push(...(read.nextAtMs === null ? [] : [read.nextAtMs]));
  }

  return { items, nextAtMs: times.length === 0 ? null : Math.min(...times) };
}
