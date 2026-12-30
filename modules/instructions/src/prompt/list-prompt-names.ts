import type { PromptRegistry } from '../types.ts';
import { PROMPT_IDS } from './constants.ts';

// Every prompt this nixie has, its own first.
export function listPromptNames(registry: PromptRegistry): readonly string[] {
  return [
    ...PROMPT_IDS.filter((prompt) => registry[prompt] !== undefined),
    ...Object.keys(registry.added),
  ];
}
