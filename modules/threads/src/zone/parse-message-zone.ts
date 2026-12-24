import { z } from 'zod';

const ZONED = z.object({ value: z.object({ zone: z.string() }) });

// The zone that a message carries beside its words, or null. A feature may post the user's words under
// a type of its own, so this reads the one field that every such type names alike.
export function parseMessageZone(payload: unknown): string | null {
  return ZONED.safeParse(payload).data?.value.zone ?? null;
}
