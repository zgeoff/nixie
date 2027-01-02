import type { PromptRegistry } from '../types.ts';

// Every prompt this nixie has, its own first.
export function listPromptNames(registry: PromptRegistry): readonly string[] {
  return ['shared', ...Object.keys(registry.added)];
}
