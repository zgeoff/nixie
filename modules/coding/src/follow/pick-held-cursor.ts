import type { ConnectedService } from '../types.ts';
import type { TrailPlace } from './types.ts';

// The place held in memory, or null when it belongs to another service or the store's place moved
// since.
export function pickHeldCursor(
  service: Pick<ConnectedService, 'serviceID' | 'cursor'>,
  place: TrailPlace | null,
): string | null {
  return place !== null &&
    place.serviceID === service.serviceID &&
    place.savedCursor === service.cursor
    ? place.cursor
    : null;
}
