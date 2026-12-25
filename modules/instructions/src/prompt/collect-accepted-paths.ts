import invariant from 'tiny-invariant';
import type { PromptShape } from '../types.ts';

// A part reads the prompt's paths and the parts before it; the template reads every part.
export function collectAcceptedPaths(shape: PromptShape, part: string | null): readonly string[] {
  const partNames = Object.keys(shape.parts);

  if (part === null) {
    return [...shape.paths, ...partNames.map((name) => `parts.${name}`)];
  }

  const index = partNames.indexOf(part);

  invariant(index !== -1, `the prompt has no part ${part}`);

  return [...shape.paths, ...partNames.slice(0, index).map((name) => `parts.${name}`)];
}
