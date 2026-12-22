import { defineFeature } from '@heynixie/kernel';
import { isTimeZone } from './is-time-zone.ts';
import { buildTimeNow } from './now/build-time-now.ts';
import type { TimeOptions } from './types.ts';

// The time now alone, with no trigger, for a distribution that runs no threads.
export function time(options: TimeOptions) {
  const zone = options.zone();

  if (!isTimeZone(zone)) {
    throw new RangeError(`set zone to an IANA zone, such as Australia/Sydney: ${zone}`);
  }

  const kit = defineFeature<object>()({ name: 'time', subjects: {}, migrations: [] });
  const now = kit.operation(buildTimeNow(() => Promise.resolve(options.zone())));

  return kit.feature({ operations: { 'time.now': now } });
}
