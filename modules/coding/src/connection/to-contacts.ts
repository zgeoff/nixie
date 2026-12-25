import type { Contact } from '@heynixie/kernel';
import type { ConnectedService } from '../types.ts';

// The one place that work with the service goes to, and none while no service is connected.
export function toContacts(
  service: Pick<ConnectedService, 'origin' | 'within'> | null,
): readonly Contact[] {
  if (service === null) {
    return [];
  }

  return service.within === null
    ? [service.origin]
    : [{ origin: service.origin, within: service.within }];
}
