import type { Sites } from '@heynixie/secrets';

// Where nixie may type a password: pages of these sites, and no request of nixie's own.
export function buildPasswordSites(sites: readonly string[]): Sites {
  return { origins: [...sites], methods: [], placement: { kind: 'typed', noun: 'password' } };
}
