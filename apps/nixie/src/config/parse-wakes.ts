import { WATCHED_EVENTS } from '@heynixie/coding';
import type { WatchedEvent } from '@heynixie/coding';
import { isOneOf } from '@zgeoff/std';

// The events of a coding session that wake the assistant, or none. Null for a word that names no event.
export function parseWakes(value: string): readonly WatchedEvent[] | null {
  if (value === 'none') {
    return [];
  }

  const names = value.split(/[\s,]+/u).filter((name) => name !== '');
  const events = names.filter((name) => isOneOf(name, WATCHED_EVENTS));

  return events.length === 0 || events.length < names.length ? null : [...new Set(events)];
}
