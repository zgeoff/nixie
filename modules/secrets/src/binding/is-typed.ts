import type { Sites } from '../types.ts';
import { listBindings } from './list-bindings.ts';

// Whether nixie types the secret into a page, and so never sends it itself.
export function isTyped(sites: Sites): boolean {
  if ('approvedByAction' in sites) {
    return true;
  }

  const bindings = listBindings(sites);

  return bindings.length > 0 && bindings.every((binding) => binding.placement.kind === 'typed');
}
