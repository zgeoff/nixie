import type { FoundPage } from '../use/types.ts';

// A page with these controls in its top document, which the tab has left already.
export function buildFoundPage(origin: string, ...controls: readonly string[]): FoundPage {
  return {
    origin,
    controls: controls.map((control) => ({ control, origin, depth: 0 })),
    left: Promise.resolve(),
    secretGone: Promise.resolve(),
  };
}
