import type { Actor } from '../types.ts';

export function systemActor(feature: string): Actor {
  return { id: `system/${feature}`, label: feature };
}
