import type { SummaryTarget } from '@heynixie/agent';

// Asks for a summary in words of the feature's own, so no personal wording reaches a blind review.
export function renderBlindCompaction(summary: SummaryTarget): string {
  return `Summarize the work so far in at most ${String(summary.words)} words, with what you were asked, what you found and what is still to do. You go on from the summary alone.`;
}
