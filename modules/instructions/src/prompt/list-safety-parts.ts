import { SAFETY_PART } from '../constants.ts';
import type { PromptShape } from '../types.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';

const PART_PREFIX = 'parts.';

// The safety part of a prompt and each part that its built-in words take in, such as the rule for
// messages that a feature delivers. Empty for a prompt that has no safety part.
export function listSafetyParts(shape: PromptShape): readonly string[] {
  const safety = Object.hasOwn(shape.parts, SAFETY_PART) ? shape.parts[SAFETY_PART] : undefined;

  return safety === undefined
    ? []
    : [
        SAFETY_PART,
        ...collectTemplatePaths(safety.text)
          .filter((path) => path.startsWith(PART_PREFIX))
          .map((path) => path.slice(PART_PREFIX.length)),
      ];
}
