import type { ModelCallUsage } from '@heynixie/wire/gateway';

export function countContextTokens(usage: ModelCallUsage): number {
  return (
    usage.uncachedInputTokens +
    usage.cacheReadTokens +
    usage.cacheWrite5mTokens +
    usage.cacheWrite1hTokens
  );
}
