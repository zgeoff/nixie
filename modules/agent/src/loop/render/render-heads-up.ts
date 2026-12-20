// v1's line before compaction, so the model can save what it wants to keep.
export function renderHeadsUp(tokensLeft: number, threshold: number): string {
  return `Compaction in about ${formatTokens(tokensLeft)} tokens (at ${String(Math.round(threshold * 100))}% of the window). Save anything worth keeping now.`;
}

function formatTokens(tokens: number): string {
  return tokens >= 1000 ? `${String(Math.round(tokens / 1000))}k` : String(tokens);
}
