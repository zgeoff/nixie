import { UnreadableEventError } from '@heynixie/events';

// What the parser gives, or null for a stored body that doesn't fit its kind, for a reader that one
// bad body must not stop.
export function parseOrNull<T>(parse: () => T): T | null {
  try {
    return parse();
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
