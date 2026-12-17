import invariant from 'tiny-invariant';
import type { PromptID } from '../types.ts';
import { promptRegistry } from './prompt-registry.ts';

// A part reads the prompt's paths and the parts before it; the template reads every part.
export function collectAcceptedPaths(id: PromptID, part: string | null): readonly string[] {
  const entry = promptRegistry[id];
  const partNames = Object.keys(entry.parts);

  if (part === null) {
    return [...entry.paths, ...partNames.map((name) => `parts.${name}`)];
  }

  const index = partNames.indexOf(part);

  invariant(index !== -1, `the ${id} prompt has no part ${part}`);

  return [...entry.paths, ...partNames.slice(0, index).map((name) => `parts.${name}`)];
}
