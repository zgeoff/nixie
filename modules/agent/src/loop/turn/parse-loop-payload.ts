import { parseStored } from '@heynixie/kernel';
import type { z } from 'zod';
import { LOOP_PAYLOAD_SCHEMAS } from './loop-payload-schemas.ts';
import type { LoopPayload, WordedKind } from './loop-payload-schemas.ts';

const READERS: { readonly [Kind in WordedKind]: z.ZodType<LoopPayload<Kind>> } =
  LOOP_PAYLOAD_SCHEMAS;

// The one reader of the words that each transcript event holds, in every shape a kept store holds. It
// throws UnreadableEventError for one that doesn't fit.
export function parseLoopPayload<Kind extends WordedKind>(
  kind: Kind,
  payload: unknown,
): LoopPayload<Kind> {
  return parseStored(kind, READERS[kind], payload);
}
