import { parseEvent } from './parse-event.ts';
import type { EventSource } from './parse-event.ts';
import { toChangedEvent } from './to-changed-event.ts';
import type { ChangedEvent } from './to-changed-event.ts';

// The event in Google's answer to a write. An answer with none leaves nobody sure of what happened.
export function parseChangedEvent(
  body: unknown,
  source: EventSource,
  isOurs: boolean,
): ChangedEvent {
  const event = parseEvent(body, source);

  if (event === null) {
    throw new Error('Google answered a change with no event');
  }

  return toChangedEvent(event, isOurs);
}
