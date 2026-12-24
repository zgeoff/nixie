import { SAFETY_PART } from '../constants.ts';
import type { PromptOverride, PromptSafety, PromptShape } from '../types.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';

// What an override does to the safety part of its prompt, or null for a prompt that has none.
export function pickPromptSafety(
  shape: PromptShape,
  override: PromptOverride | null,
): PromptSafety | null {
  if (!Object.hasOwn(shape.parts, SAFETY_PART)) {
    return null;
  }

  const template = override?.template ?? shape.template;

  if (!collectTemplatePaths(template).includes(`parts.${SAFETY_PART}`)) {
    return 'left-out';
  }

  return override !== null && Object.hasOwn(override.parts, SAFETY_PART) ? 'replaced' : 'built-in';
}
