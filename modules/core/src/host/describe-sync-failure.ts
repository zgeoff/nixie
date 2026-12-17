import type { ProjectionSync } from '@heynixie/events';

// Names the projection, then the event the rebuild stopped at, then the cause, so an owner can find
// the damaged event.
export function describeSyncFailure(
  synced: Exclude<ProjectionSync, { readonly kind: 'synced' }>,
): string {
  const projection = `${synced.kind}: ${synced.owner}/${synced.name}`;

  if (synced.kind !== 'failed') {
    return projection;
  }

  const event = synced.eventID === null ? '' : `: event ${synced.eventID}`;

  return `${projection}${event}: ${synced.detail}`;
}
