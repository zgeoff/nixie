import { z } from 'zod';
import { LINK_TYPES } from '../constants.ts';
import type { LinkTarget, LinkType } from '../types.ts';

export interface LinkedPayload {
  readonly to: LinkTarget;
  readonly type: LinkType;
  readonly reason: string | null;
}

const nonEmpty = z.string().min(1);
const noteTarget = z.strictObject({ kind: z.literal('note'), noteID: nonEmpty });
const eventTarget = z.strictObject({ kind: z.literal('event'), eventID: nonEmpty });

const linkedPayloadSchema = z.strictObject({
  to: z.discriminatedUnion('kind', [noteTarget, eventTarget]),
  type: z.enum(LINK_TYPES),
  reason: z.string().nullable(),
});

// The sealed payload of a notebook.linked event, or null for one that holds no link. An importer
// checks what it builds with the same schema.
export function parseLinkedPayload(payload: unknown): LinkedPayload | null {
  const parsed = linkedPayloadSchema.safeParse(payload);

  return parsed.success ? parsed.data : null;
}
