import type { FoundPage } from '../use/types.ts';

// A page with one control in its top document, which the tab has left already.
export function buildFoundPage(origin: string, control: string): FoundPage {
  return {
    origin,
    controls: [{ control, origin, depth: 0 }],
    left: Promise.resolve(),
    cardGone: Promise.resolve(),
  };
}
