import type { RingStop } from './pick-ring-refusal';

export type RingResult = { readonly kind: 'ringing'; readonly callID: string } | RingStop;
