import type { PromptOverrides, PromptRegistry, PromptWithoutSafety } from '../types.ts';
import { findPromptShape } from './find-prompt-shape.ts';
import { listPromptNames } from './list-prompt-names.ts';
import { pickPromptSafety } from './pick-prompt-safety.ts';

// The prompts whose override drops or rewrites the safety part, so the operator's log can say so.
export function collectPromptsWithoutSafety(
  registry: PromptRegistry,
  overrides: PromptOverrides,
): readonly PromptWithoutSafety[] {
  return listPromptNames(registry).flatMap((prompt): PromptWithoutSafety[] => {
    const shape = findPromptShape(registry, prompt);
    const safety = shape === null ? null : pickPromptSafety(shape, overrides[prompt] ?? null);

    return safety === null || safety === 'built-in' ? [] : [{ prompt, safety }];
  });
}
