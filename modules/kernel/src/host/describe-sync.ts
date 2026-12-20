import type { EventLog } from '../core-tier/types.ts';

export function describeSync(
  synced: Exclude<Awaited<ReturnType<EventLog['syncProjections']>>, { kind: 'synced' }>,
): string {
  if (synced.kind === 'duplicate-projection') {
    return `two projections are named ${synced.owner}.${synced.name}`;
  }

  return `${synced.owner}.${synced.name} failed on ${synced.eventID ?? 'no event'}: ${synced.detail}`;
}
