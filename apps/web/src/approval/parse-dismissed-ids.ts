import { z } from 'zod';

// The proposal IDs in the stored text. Text that is missing, is not JSON or has another shape
// holds no dismissals.
export function parseDismissedIDs(text: string | null): ReadonlySet<string> {
  if (text === null) {
    return new Set();
  }

  try {
    const ids = z.array(z.string()).safeParse(JSON.parse(text));
    const dismissed = ids.success ? ids.data : [];

    return new Set(dismissed);
  } catch {
    return new Set();
  }
}
