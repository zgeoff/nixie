import { listBindings } from '../binding/list-bindings.ts';
import type { Binding, Sites } from '../types.ts';
import { findBindingRefusal } from './find-binding-refusal.ts';
import type { OutgoingRequest } from './find-binding-refusal.ts';
import { findReachRefusal } from './find-reach-refusal.ts';

export type PickedBinding =
  | { readonly kind: 'fits'; readonly binding: Binding }
  | { readonly kind: 'refused'; readonly why: string; readonly code?: 'OUTSIDE_SITES' };

// The first of the sites' bindings that allows the request, or why the first of them refuses it.
export function pickBinding(sites: Sites, request: OutgoingRequest): PickedBinding {
  const bindings = listBindings(sites);
  const refusals: string[] = [];

  for (const binding of bindings) {
    const refusal = findBindingRefusal(binding, request);

    if (refusal === null) {
      return { kind: 'fits', binding };
    }

    refusals.push(refusal);
  }

  const isOutsideSites =
    bindings.length > 0 && bindings.every((binding) => findReachRefusal(binding, request) !== null);

  return {
    kind: 'refused',
    why: refusals[0] ?? 'the bound fetch refused a secret that is only ever typed into a page',
    ...(isOutsideSites ? { code: 'OUTSIDE_SITES' } : {}),
  };
}
