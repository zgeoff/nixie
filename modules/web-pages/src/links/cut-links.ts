import type { LinkedParts } from './collect-linked-parts.ts';

export interface LinkLimits {
  // the most links of one text, each place that shows one counted
  readonly links: number;

  // the most characters of the targets of those links, each target counted once
  readonly targetChars: number;
}

// Leaves out each link past a limit, and keeps its words. A tag and a target are far longer than the
// link that a page writes, so without a limit one page could fill the store.
export function cutLinks(linked: LinkedParts, limits: LinkLimits): LinkedParts {
  const kept = new Set<number>();

  let links = 0;
  let targetChars = 0;

  const parts = linked.parts.filter((part) => {
    if (typeof part === 'string') {
      return true;
    }

    const target = linked.targets[part.link] ?? '';
    const addedChars = kept.has(part.link) ? 0 : target.length;

    if (links === limits.links || targetChars + addedChars > limits.targetChars) {
      return false;
    }

    links += 1;
    targetChars += addedChars;

    kept.add(part.link);

    return true;
  });

  return { parts, targets: linked.targets };
}
