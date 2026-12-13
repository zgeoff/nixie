import { countTextTokens } from '@heynixie/compaction';
import type { ContentSource } from '@heynixie/log/records';
import type { MemoryApproval } from '@heynixie/sessions/memory';
import { renderSubjectGroups } from '@heynixie/sessions/memory';
import { mintBlockID } from '@heynixie/wire/text';
import type { MemoryChange, MemoryOrigin, MemorySubject, ShownMemorySource } from '../types';

export interface CorePin {
  readonly itemID: string;
  readonly shortID: string;
  readonly subject: MemorySubject;

  readonly version: number;
  readonly change: MemoryChange;
  readonly revision: number;
  readonly text: string;
  readonly origin: MemoryOrigin;
  readonly source: ContentSource;
  readonly approval: MemoryApproval | null;
  readonly evidenceQuote: string | null;
  readonly sources?: readonly ShownMemorySource[];
}

export interface CoreCountContext {
  readonly ownerName: string;
}

const widestDay = Date.UTC(2000, 8, 30);

// An edit can span two local days, so reserve both full dates even before the write has a time.
const widestFirstDay = Date.UTC(1999, 8, 30);

export function countPinnedCoreTokens(context: CoreCountContext, core: readonly CorePin[]): number {
  if (core.length === 0) {
    return 0;
  }

  const lines = { ownerName: context.ownerName, defaultZone: 'UTC', now: new Date(0) };

  // The budget counts what the owner pinned. The fence markup around each item's text is a fixed
  // cost of rendering that the budget leaves out. Each item gets its own random fence, and only
  // that item's exact wrapper comes out, so markup inside an item's text stays in the count.
  const fences: string[] = [];

  const mint = (): string => {
    const fence = mintBlockID();

    fences.push(fence);

    return fence;
  };

  let rendered = renderSubjectGroups(
    core.map((item) => ({
      ...item,
      recordedAt: widestDay,
      ...(item.change === 'edited' ? { firstRecordedAtMs: widestFirstDay } : {}),
    })),
    lines,
    mint,
  ).join('\n');

  for (const fence of fences) {
    rendered = rendered
      .replace(`<memory-text fence="${fence}">\n`, '')
      .replace(`\n</memory-text fence="${fence}">`, '');
  }

  return countTextTokens(rendered);
}
