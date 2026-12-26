import { formatTokenCount } from './format-token-count.ts';
import type { Turn } from './types.ts';

// Where a summary took the place of older messages, with why and how full the model was before and
// after. A side that its provider reported no tokens for is left out.
export function formatSummary(compaction: NonNullable<Turn['compaction']>): string {
  const before = compaction.tokensBefore;
  const after = compaction.tokensAfter;
  const why = 'A summary replaced the older messages for the model, which was nearly full';

  if (before === null) {
    return after === null ? why : `${why} · ${formatTokenCount(after)} tokens after`;
  }

  return after === null
    ? `${why} · ${formatTokenCount(before)} tokens before`
    : `${why} · ${formatTokenCount(before)} → ${formatTokenCount(after)} tokens`;
}
