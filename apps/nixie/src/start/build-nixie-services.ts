import type { Service } from '@heynixie/kernel';
import { timers } from '@heynixie/timers';

// The services nixie turns on. The timers read times in the configured zone.
export function buildNixieServices(zone: string): readonly Service[] {
  return [timers.create({ readZone: () => Promise.resolve(zone) })];
}
