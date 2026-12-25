import { refuse } from '@heynixie/kernel';
import type { ActRefusal } from './act-refusal.ts';
import type { ActRefused } from './types.ts';

export function refuseAct(
  kind: ActRefusal['kind'],
  message: string,
): { readonly kind: 'refused'; readonly refusal: ActRefusal } {
  return refuse({ kind, message });
}

// The same from an attempt, which has no page to show.
export function buildRefused(reason: ActRefused['reason'], message: string): ActRefused {
  return { kind: 'refused', reason, message, page: null };
}
