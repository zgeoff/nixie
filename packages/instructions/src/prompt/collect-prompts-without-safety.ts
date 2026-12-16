import type { PromptID, PromptOverrides } from '../types.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';
import { PROMPT_IDS } from './prompt-registry.ts';

export interface PromptWithoutSafety {
  readonly id: PromptID;
  readonly safety: 'replaced' | 'omitted';
}

// The prompts whose override drops or rewrites the safety part, so the start log can say so.
export function collectPromptsWithoutSafety(
  overrides: PromptOverrides,
): readonly PromptWithoutSafety[] {
  return PROMPT_IDS.flatMap((id): PromptWithoutSafety[] => {
    const override = overrides[id];

    if (override === undefined) {
      return [];
    }

    if (
      override.template !== null &&
      !collectTemplatePaths(override.template).includes('parts.safety')
    ) {
      return [{ id, safety: 'omitted' }];
    }

    return override.parts['safety'] === undefined ? [] : [{ id, safety: 'replaced' }];
  });
}
