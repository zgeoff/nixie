import type { PromptTarget, PromptsInForce } from '../types';
import { buildPromptOverrideHash } from './build-prompt-override-hash';

export function readPromptBaseHash(
  inForce: PromptsInForce | null,
  id: PromptTarget,
): string | null {
  return id === 'persona'
    ? (inForce?.personaVersion ?? null)
    : buildPromptOverrideHash(inForce?.prompts[id]);
}
