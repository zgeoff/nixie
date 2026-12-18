import { buildSites } from './build-sites.ts';
import type { CredentialHeader } from './build-sites.ts';

// A provider that takes a key or a token. asks finishes the sentence "Paste …".
export function buildPaste(origin: string, header: CredentialHeader, asks: string) {
  return { kind: 'paste', sites: buildSites(origin, header), asks } as const;
}
