import type { Prepared } from '@heynixie/tools/definition';

export function buildPreparedDisplay(destinations: readonly string[]): Prepared {
  return destinations.length > 0 ? { destinations, effects: ['write', 'fetch'] } : { destinations };
}
