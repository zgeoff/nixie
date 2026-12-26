import type { SubjectRef } from '../modules/types.ts';

// What a message is about, as the text that groups the messages sent in one order.
export function formatThing(about: SubjectRef | null): string {
  return about === null ? 'conversation' : `${about.type}/${about.id}`;
}
