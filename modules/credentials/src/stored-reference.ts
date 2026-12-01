import { z } from 'zod';

const storedPrefix = 'stored:';

// A model profile's credential that the user stores from the admin page, in place of an entry of
// the secrets file.
export const storedReference = z
  .string()
  .regex(/^stored:[a-z0-9][a-z0-9-]*$/u, 'use stored:<name>, with a lowercase slug as the name');

// The name a `stored:<name>` reference holds, or null for any other reference.
export function parseStoredReference(reference: string): string | null {
  return reference.startsWith(storedPrefix) ? reference.slice(storedPrefix.length) : null;
}
