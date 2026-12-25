import { UNKNOWN_AUTHORITY_NOTE } from '../constants.ts';

// The notes of the ask and deny rules in each starter set that v1 shipped. An imported ask or deny is
// written in your name, so its note would read as your words. An imported allow waits on a card that
// nixie asks, so its note reads as nixie's.
const V1_SHIPPED_NOTES: ReadonlySet<string> = new Set([
  'Ask before any other deletion.',
  'An export, such as a memory or event log export, leaves nixie.',
  'Changing the password of an account nixie did not create asks first.',
  'A task without the persona reads your memory only with your approval.',
  'A coding session starts or joins only with your approval, even one you asked for.',
]);

// Whether an imported rule's note holds words that you never wrote: v1's own, or the import's own at
// the end of one.
export function isV1ShippedNote(note: string): boolean {
  return V1_SHIPPED_NOTES.has(note) || note.endsWith(UNKNOWN_AUTHORITY_NOTE);
}
