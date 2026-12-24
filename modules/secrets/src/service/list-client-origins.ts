import { listBindings } from '../binding/list-bindings.ts';
import type { Sites } from '../types.ts';

// The token sites that a client's secret may go to. One that may also go elsewhere has none.
export function listClientOrigins(sites: Sites): readonly string[] {
  const bindings = listBindings(sites);

  return bindings.every((binding) => binding.placement.kind === 'client')
    ? bindings.flatMap((binding) => binding.origins)
    : [];
}
