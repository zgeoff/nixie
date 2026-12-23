import type { Binding } from '../types.ts';

// A site written for sockets takes the socket as its web origin would.
export function toWebBinding(binding: Binding): Binding {
  return {
    ...binding,
    origins: binding.origins.map((origin) => origin.replace(/^ws/u, 'http')),
  };
}
