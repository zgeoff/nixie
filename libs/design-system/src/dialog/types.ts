import type { RefObject } from 'react';

export type DialogSize = 'form' | 'question' | 'wide';

// The element that takes the focus when a dialog closes and the one that opened it is gone.
export type FocusTarget = RefObject<HTMLElement | null>;
