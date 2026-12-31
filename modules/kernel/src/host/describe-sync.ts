import type { EventLog } from '../core-tier/types.ts';

// After event migrations ran, says which, and leaves out why the rebuild failed, because that text can
// quote an event.
export function describeSync(
  synced: Exclude<Awaited<ReturnType<EventLog['syncProjections']>>, { kind: 'synced' }>,
  migrated: readonly string[],
): string {
  if (synced.kind === 'duplicate-projection') {
    return `two projections are named ${synced.owner}.${synced.name}`;
  }

  const failure =
    synced.eventID === null
      ? `${synced.owner}.${synced.name} failed to rebuild`
      : `${synced.owner}.${synced.name} can't read event ${synced.eventID}`;

  return migrated.length === 0
    ? `${failure}: ${synced.detail}`
    : `${failure} after the event migrations ${migrated.join(', ')}. Every event is as it was`;
}
