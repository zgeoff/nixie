// The line before compaction, so the model can save what it wants to keep.
export function renderHeadsUp(tokensLeft: number): string {
  return `nixie will replace this conversation with a summary in about ${formatTokens(tokensLeft)} tokens. Save anything worth keeping now.`;
}

function formatTokens(tokens: number): string {
  return tokens >= 1000 ? `${String(Math.round(tokens / 1000))}k` : String(tokens);
}
