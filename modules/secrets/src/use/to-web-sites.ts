import { listBindings } from '../binding/list-bindings.ts';
import type { Binding, Sites } from '../types.ts';

// A site written for sockets takes the socket as its web origin would.
export function toWebSites(sites: Sites): readonly Binding[] {
  return listBindings(sites).map((binding) => toWebBinding(binding));
}

function toWebBinding(binding: Binding): Binding {
  return {
    ...binding,
    origins: binding.origins.map((origin) => origin.replace(/^ws/u, 'http')),
  };
}
