import { SAFETY_PART } from '../constants.ts';
import type { PromptOverride, PromptSafety, PromptShape } from '../types.ts';
import { collectSafetyWords } from './collect-safety-words.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';
import { listSafetyParts } from './list-safety-parts.ts';

// What an override does to the safety part of its prompt, or null for a prompt that has none. Words
// emptied by the override leave the part out as a layout without it does, since none stand in for them.
export function pickPromptSafety(
  shape: PromptShape,
  override: PromptOverride | null,
): PromptSafety | null {
  const parts = listSafetyParts(shape);

  if (parts.length === 0) {
    return null;
  }

  if (override === null) {
    return collectTemplatePaths(shape.template).includes(`parts.${SAFETY_PART}`)
      ? 'built-in'
      : 'left-out';
  }

  const words = collectSafetyWords(shape, override);

  if (!words.has(SAFETY_PART) || [...words.values()].some((text) => text?.trim() === '')) {
    return 'left-out';
  }

  return parts.some((part) => Object.hasOwn(override.parts, part)) ? 'replaced' : 'built-in';
}
