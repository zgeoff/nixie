import type { RecalledItem } from '../../types.ts';
import { countCodePoints } from '../../utils/count-code-points.ts';

export interface CutItems {
  readonly items: RecalledItem[];

  // the short IDs of the items that didn't fit
  readonly leftOut: string[];
}

// The items that fit, the first always among them. A first item that is too long alone gives up its
// oldest versions, and says how many.
export function cutRecalledItems(items: readonly RecalledItem[], maxCharacters: number): CutItems {
  const kept: RecalledItem[] = [];
  let used = 0;

  for (const item of items) {
    const fitted = kept.length === 0 ? cutHistory(item, maxCharacters) : item;
    const size = countCodePoints(JSON.stringify(fitted));

    if (kept.length > 0 && used + size > maxCharacters) {
      break;
    }

    used += size;

    kept.push(fitted);
  }

  return { items: kept, leftOut: items.slice(kept.length).map((item) => item.shortID) };
}

function cutHistory(item: RecalledItem, maxCharacters: number): RecalledItem {
  const history = item.history ?? [];
  let first = 0;
  let size = countCodePoints(JSON.stringify(item));

  while (size > maxCharacters && first < history.length) {
    size -= countCodePoints(JSON.stringify(history[first])) + 1;
    first += 1;
  }

  return first === 0 ? item : { ...item, history: history.slice(first), historyLeftOut: first };
}
