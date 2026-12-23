import { UnreadableEventError } from '@heynixie/kernel';
import type { PayloadOpened } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { SavedPayload } from './parse-saved-payload.ts';
import { parseSavedPayload } from './parse-saved-payload.ts';

export type FoundPayload =
  | { readonly kind: 'found'; readonly payload: SavedPayload }
  | { readonly kind: 'damaged'; readonly detail: string };

// What a saved file's record holds, or null once it was erased. A record that opens and doesn't fit is
// damaged too.
export function findSavedPayload(opened: PayloadOpened): FoundPayload | null {
  return match(opened)
    .returnType<FoundPayload | null>()
    .with({ kind: 'erased' }, () => null)
    .with({ kind: 'damaged' }, (damaged) => ({ kind: 'damaged', detail: damaged.detail }))
    .with({ kind: 'present' }, (present) => {
      try {
        return { kind: 'found', payload: parseSavedPayload(present.payload) };
      } catch (error) {
        if (error instanceof UnreadableEventError) {
          return { kind: 'damaged', detail: error.message };
        }

        throw error;
      }
    })
    .exhaustive();
}
