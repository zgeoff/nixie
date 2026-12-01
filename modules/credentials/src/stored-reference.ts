import { z } from 'zod';

const storedPrefix = 'stored:';

// A model profile's credential that the user stores from the admin page, in place of an entry of
// the secrets file. The name holds up to the 100 characters that the admin page's write takes.
export const storedReference = z
  .string()
  .regex(
    /^stored:[a-z0-9][a-z0-9-]{0,99}$/u,
    'use stored:<name>, with a lowercase slug of at most 100 characters as the name',
  );

// The name a `stored:<name>` reference holds, or null for any other reference.
export function parseStoredReference(reference: string): string | null {
  return reference.startsWith(storedPrefix) ? reference.slice(storedPrefix.length) : null;
}
