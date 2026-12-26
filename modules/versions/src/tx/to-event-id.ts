import type { EventID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// Every event ID versions holds was read from an envelope the log returned.
export function toEventID(value: string): EventID {
  invariant(isEventID(value), 'versions keeps only event IDs the log returned');

  return value;
}

function isEventID(value: string): value is EventID {
  return value.length > 0;
}
