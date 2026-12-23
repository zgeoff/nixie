import type { WiredRead } from '@heynixie/kernel';
import { readListed } from './read-listed.ts';

// What the operation declares that it does. One that declares nothing is known by its own name.
export function readEffects(wired: WiredRead, operation: string): readonly string[] {
  const effects = readListed(wired, operation)?.effects ?? [];

  return effects.length === 0 ? [operation] : effects;
}
