import type { PromptOverride, PromptShape } from '../types.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';
import { listSafetyParts } from './list-safety-parts.ts';

// The user's own words for each safety part that the prompt takes in, by the part's name. The layout
// takes a part in, or another part that is taken in does.
export function collectSafetyWords(
  shape: PromptShape,
  override: PromptOverride,
): ReadonlyMap<string, string> {
  const safetyParts = listSafetyParts(shape);

  const paths = new Set(collectTemplatePaths(override.template ?? shape.template));
  const words = new Map<string, string>();

  // A part reads only the parts before it, so the last one goes first.
  for (const [name, part] of Object.entries(shape.parts).toReversed()) {
    if (paths.has(`parts.${name}`)) {
      const yours = Object.hasOwn(override.parts, name) ? override.parts[name] : undefined;

      for (const path of collectTemplatePaths(yours ?? part.text)) {
        paths.add(path);
      }

      if (yours !== undefined && safetyParts.includes(name)) {
        words.set(name, yours);
      }
    }
  }

  return words;
}
