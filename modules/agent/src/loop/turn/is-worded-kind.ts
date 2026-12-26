import { LOOP_PAYLOAD_SCHEMAS } from './loop-payload-schemas.ts';
import type { WordedKind } from './loop-payload-schemas.ts';

// Whether an event of the kind holds words.
export function isWordedKind(kind: string): kind is WordedKind {
  return Object.hasOwn(LOOP_PAYLOAD_SCHEMAS, kind);
}
