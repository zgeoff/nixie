import { UnreadableEventError } from '@heynixie/kernel';
import type { LoopPayload, WordedKind } from './loop-payload-schemas.ts';
import { parseLoopPayload } from './parse-loop-payload.ts';
import type { Opened } from './types.ts';

type Parsed<Kind extends WordedKind> =
  | { readonly kind: 'present'; readonly payload: LoopPayload<Kind> }
  | Exclude<Opened, { readonly kind: 'present' }>;

// The words of an opened record, or undefined for a record that wasn't opened. Words that don't fit
// their kind read as damaged, so one record never stops the thread.
export function parseOpened<Kind extends WordedKind>(
  kind: Kind,
  opened: Opened | undefined,
): Parsed<Kind> | undefined {
  if (opened?.kind !== 'present') {
    return opened;
  }

  try {
    return { kind: 'present', payload: parseLoopPayload(kind, opened.payload) };
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return { kind: 'damaged', detail: error.message };
    }

    throw error;
  }
}
