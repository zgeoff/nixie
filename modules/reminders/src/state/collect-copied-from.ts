import type { EventEnvelope } from '@heynixie/core';

// The history events an imported reminders.set copied its text from, which forgetting the reminder
// erases. Only the import writes these references; on a native event they are ignored, so no
// reminders event can make a forget erase another feature's event.
export function collectCopiedFrom(event: Pick<EventEnvelope, 'origin' | 'references'>): string[] {
  if (event.origin !== 'imported') {
    return [];
  }

  return event.references
    .filter((reference) => reference.role === 'copied-from' && reference.target.type === 'event')
    .map((reference) => reference.target.id);
}
