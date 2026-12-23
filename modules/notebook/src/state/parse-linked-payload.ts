import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { LINKED_KIND, LINK_TYPES } from '../constants.ts';
import type { LinkTarget, LinkType } from '../types.ts';

export interface LinkedPayload {
  readonly to: LinkTarget;
  readonly type: LinkType;
  readonly reason: string | null;
}

const nonEmpty = z.string().min(1);
const noteTarget = z.object({ kind: z.literal('note'), noteID: nonEmpty });
const eventTarget = z.object({ kind: z.literal('event'), eventID: nonEmpty });

const linkedPayloadSchema = z.object({
  to: z.discriminatedUnion('kind', [noteTarget, eventTarget]),
  type: z.enum(LINK_TYPES),
  reason: z.string().nullable(),
});

// The sealed payload of a notebook.linked event. It throws UnreadableEventError for one that holds
// no link. An importer checks what it builds here.
export function parseLinkedPayload(payload: JsonObject): LinkedPayload {
  return parseStored(LINKED_KIND, linkedPayloadSchema, payload);
}
