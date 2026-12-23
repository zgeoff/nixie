import type { ZodType } from 'zod';
import { UnreadableEventError } from './unreadable-event-error.ts';

// Reads a payload, a clear or an attachment of a stored event. Pass a schema of z.object, which drops
// each field that it doesn't name, so an event with a newer field still reads.
export function parseStored<T>(eventKind: string, schema: ZodType<T>, stored: unknown): T {
  const parsed = schema.safeParse(stored);

  if (parsed.success) {
    return parsed.data;
  }

  throw new UnreadableEventError(eventKind, parsed.error.issues[0]?.path.join('.') ?? '');
}
