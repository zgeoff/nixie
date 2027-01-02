import type { PromptRegistry, PromptShape } from '../types.ts';

// The built-in words of a prompt by its name, which can come from a stored edit or a model.
export function findPromptShape(registry: PromptRegistry, prompt: string): PromptShape | null {
  if (prompt === 'shared') {
    return registry.shared;
  }

  return Object.hasOwn(registry.added, prompt) ? (registry.added[prompt] ?? null) : null;
}
