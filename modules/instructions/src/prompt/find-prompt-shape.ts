import type { PromptRegistry, PromptShape } from '../types.ts';
import { PROMPT_IDS } from './constants.ts';

// The built-in words of a prompt by its name, which can come from a stored edit or a model.
export function findPromptShape(registry: PromptRegistry, prompt: string): PromptShape | null {
  const own = PROMPT_IDS.find((id) => id === prompt);

  if (own !== undefined) {
    return registry[own] ?? null;
  }

  return Object.hasOwn(registry.added, prompt) ? (registry.added[prompt] ?? null) : null;
}
