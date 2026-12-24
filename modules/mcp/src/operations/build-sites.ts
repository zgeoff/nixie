import type { ServerAddress } from '../types.ts';

// Where the key or the token of a server may go: its one path, with each request that nixie sends.
export function buildSites(address: ServerAddress) {
  return {
    origins: [address.origin],
    paths: [address.path],
    methods: ['POST' as const],
    placement: { kind: 'header' as const, header: 'authorization', scheme: 'bearer' as const },
  };
}
