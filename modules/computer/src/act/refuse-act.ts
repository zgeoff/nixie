import { refuse } from '@heynixie/kernel';
import type { ActRefusal } from './act-refusal.ts';

export function refuseAct(
  kind: ActRefusal['kind'],
  message: string,
): { readonly kind: 'refused'; readonly refusal: ActRefusal } {
  return refuse({ kind, message });
}
