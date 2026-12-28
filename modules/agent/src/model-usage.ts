export interface ModelUsage {
  readonly inputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;

  // The part of cacheWriteTokens that the provider keeps for an hour, which costs more. Left out,
  // none is.
  readonly cacheWriteHourTokens?: number;
  readonly outputTokens: number;
}
