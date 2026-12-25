import type { JsonObject } from '@heynixie/kernel';
import { toArgumentText } from './to-argument-text.ts';

// A line of the card for each argument of a call. The server chose the name, which must not pass for a
// line of nixie's own, such as Contacts.
export function buildInputFields(input: JsonObject): { label: string; value: string }[] {
  return Object.entries(input).map(([name, value]) => ({
    label: `Input ${name}`,
    value: toArgumentText(value),
  }));
}
