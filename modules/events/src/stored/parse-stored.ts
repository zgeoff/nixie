import type { ZodType } from 'zod';
import { UnreadableEventError } from './unreadable-event-error.ts';

// Reads a payload, a clear or an attachment of a stored event, and drops each field that the schema
// doesn't name.
export function parseStored<T>(eventKind: string, schema: ZodType<T>, stored: unknown): T {
  const parsed = schema.safeParse(stored);

  if (parsed.success) {
    return parsed.data;
  }

  throw new UnreadableEventError(eventKind, parsed.error.issues[0]?.path.join('.') ?? '');
}
