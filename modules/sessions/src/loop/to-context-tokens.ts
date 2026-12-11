import type { ModelCallUsage } from '@heynixie/wire/loop';

// The context of an answered request: every token it read, and the tokens of its answer, which the
// next request reads too.
export function toContextTokens(usage: ModelCallUsage): number {
  return (
    usage.uncachedInputTokens +
    usage.cacheReadTokens +
    usage.cacheWrite5mTokens +
    usage.cacheWrite1hTokens +
    usage.outputTokens
  );
}
