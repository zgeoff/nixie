import type { EventLog } from '../core-tier/types.ts';

// After event migrations ran, says which, and leaves out why the event didn't replay, because that
// text can quote the event.
export function describeSync(
  synced: Exclude<Awaited<ReturnType<EventLog['syncProjections']>>, { kind: 'synced' }>,
  migrated: readonly string[],
): string {
  if (synced.kind === 'duplicate-projection') {
    return `two projections are named ${synced.owner}.${synced.name}`;
  }

  if (synced.eventID === null) {
    return `${synced.owner}.${synced.name} failed to rebuild: ${synced.detail}`;
  }

  return migrated.length === 0
    ? `${synced.owner}.${synced.name} can't read event ${synced.eventID}: ${synced.detail}`
    : `${synced.owner}.${synced.name} can't read event ${synced.eventID} after the event migrations ${migrated.join(', ')}. Every event is as it was`;
}
