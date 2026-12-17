import type { ContractOutputs } from '@heynixie/contract';

type Found = ContractOutputs['memory']['find'];

// Says when a search matched keywords alone though meaning search was on; null otherwise.
export function formatSearchMode(found: Pick<Found, 'searchMode' | 'fallback'>): string | null {
  if (found.fallback === 'rebuilding') {
    return 'The search index is rebuilding, so this search matched keywords only.';
  }

  if (found.fallback === 'encoder-failed') {
    return 'The meaning search failed, so this search matched keywords only.';
  }

  return null;
}
