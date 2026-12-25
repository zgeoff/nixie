import type { LinkedParts } from './collect-linked-parts.ts';
import { toLinkHref } from './to-link-href.ts';

export interface LinkLimits {
  // the most links of one text, each place that shows one counted
  readonly links: number;

  // the most characters of the targets of those links, each target counted once
  readonly targetChars: number;
}

// Leaves out each link past a limit, and keeps its words. A tag and a target are far longer than the
// link that a page writes, so without a limit one page could fill the store.
export function cutLinks(linked: LinkedParts, limits: LinkLimits): LinkedParts {
  // The limit counts the form that nixie then stores, which can be far longer than the page's own.
  const targets = linked.targets.map((target) => toLinkHref(target));

  const kept = new Set<number>();

  let links = 0;
  let targetChars = 0;

  const parts = linked.parts.filter((part) => {
    if (typeof part === 'string') {
      return true;
    }

    const target = targets[part.link] ?? '';
    const addedChars = kept.has(part.link) ? 0 : target.length;

    if (links === limits.links || targetChars + addedChars > limits.targetChars) {
      return false;
    }

    links += 1;
    targetChars += addedChars;

    kept.add(part.link);

    return true;
  });

  return { parts, targets };
}
