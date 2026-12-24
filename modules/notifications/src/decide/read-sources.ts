import type { WiredRead } from '@heynixie/kernel';
import type { WaitingItem, WaitingSource } from '../types.ts';

export interface SourcesRead {
  readonly items: readonly WaitingItem[];

  // The earliest time that an answer changes with no event, or null.
  readonly nextAtMs: number | null;

  // Each source that something waits on.
  readonly waiting: readonly {
    readonly label: string;
    readonly page: string;
    readonly count: number;
  }[];
}

export async function readSources(
  wired: WiredRead,
  sources: readonly WaitingSource[],
): Promise<SourcesRead> {
  const items: WaitingItem[] = [];
  const times: number[] = [];
  const waiting: { label: string; page: string; count: number }[] = [];

  for (const source of sources) {
    const read = await source.read(wired);

    items.push(...read.items);
    times.push(...(read.nextAtMs === null ? [] : [read.nextAtMs]));

    if (read.items.length > 0) {
      waiting.push({ label: source.label, page: source.page, count: read.items.length });
    }
  }

  return { items, nextAtMs: times.length === 0 ? null : Math.min(...times), waiting };
}
