import type { EventLog } from '../core-tier/types.ts';

export function describeSync(
  synced: Exclude<Awaited<ReturnType<EventLog['syncProjections']>>, { kind: 'synced' }>,
): string {
  if (synced.kind === 'duplicate-projection') {
    return `two projections are named ${synced.owner}.${synced.name}`;
  }

  return synced.eventID === null
    ? `${synced.owner}.${synced.name} failed to rebuild: ${synced.detail}`
    : `${synced.owner}.${synced.name} can't read event ${synced.eventID}: ${synced.detail}`;
}
