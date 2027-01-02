import type { RefObject } from 'react';

export type DialogSize = 'form' | 'question' | 'wide';

// centre: in the middle of the window. start: the full height at the side where a line begins.
// anchor: under the element that has the anchor name.
export type DialogPlacement =
  | { readonly kind: 'anchor'; readonly name: `--${string}` }
  | { readonly kind: 'centre' }
  | { readonly kind: 'start' };

// The element that takes the focus when a dialog closes and the one that opened it is gone.
export type FocusTarget = RefObject<HTMLElement | null>;
