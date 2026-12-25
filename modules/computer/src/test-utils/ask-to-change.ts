import type { PolicyInput, Ruling, WiredRead } from '@heynixie/kernel';

// A policy that asks about anything that changes data, and allows the rest.
export function askToChange(_wired: WiredRead, input: PolicyInput): Promise<Ruling> {
  const reason = { text: 'it changes a site', credits: [] };

  return Promise.resolve({ kind: input.impact.changesData ? 'ask' : 'allow', reason });
}
