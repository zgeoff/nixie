import { SAFETY_PART } from '../constants.ts';
import type { PromptOverride, PromptSafety, PromptShape } from '../types.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';
import { listSafetyParts } from './list-safety-parts.ts';

// What an override does to the safety part of its prompt, or null for a prompt that has none.
export function pickPromptSafety(
  shape: PromptShape,
  override: PromptOverride | null,
): PromptSafety | null {
  const parts = listSafetyParts(shape);

  if (parts.length === 0) {
    return null;
  }

  const template = override?.template ?? shape.template;

  if (!collectTemplatePaths(template).includes(`parts.${SAFETY_PART}`)) {
    return 'left-out';
  }

  return override !== null && parts.some((part) => Object.hasOwn(override.parts, part))
    ? 'replaced'
    : 'built-in';
}
