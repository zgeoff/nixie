import type { EventEnvelope } from '@heynixie/core';
import {
  CONTEXT_ROLE,
  CONTEXT_SUBJECT_TYPE,
  COPIED_FROM_ROLE,
  EVENT_TARGET_TYPE,
} from '../constants.ts';

export interface ImportedLinks {
  readonly copiedFrom: readonly string[];
  readonly contextID: string | null;
}

// The history events an imported event copies and the context it belongs to. Only the import
// writes these references; on a native event they are ignored, so no conversation event can make
// a forget erase another feature's event.
export function collectImportedLinks(
  event: Pick<EventEnvelope, 'origin' | 'references'>,
): ImportedLinks {
  if (event.origin !== 'imported') {
    return { copiedFrom: [], contextID: null };
  }

  const copiedFrom = event.references
    .filter(
      (reference) =>
        reference.role === COPIED_FROM_ROLE && reference.target.type === EVENT_TARGET_TYPE,
    )
    .map((reference) => reference.target.id);

  const context = event.references.find(
    (reference) =>
      reference.role === CONTEXT_ROLE && reference.target.type === CONTEXT_SUBJECT_TYPE,
  );

  return { copiedFrom, contextID: context?.target.id ?? null };
}
