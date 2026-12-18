import type { ProviderProfile } from '../types.ts';

// v1's cache_ttl: long keeps the prompt cache for an hour.
export interface CacheOptions {
  readonly cacheLifetime?: ProviderProfile['cacheLifetime'];
}
