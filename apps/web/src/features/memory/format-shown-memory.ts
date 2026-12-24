import type { ShownItem } from '../../system/modules/types.ts';
import type { Recalled } from './types.ts';

interface ShownMemory {
  // its ID and the first line of its text
  readonly line: string;
  readonly text: string;
}

// One memory as a turn showed it to the model. recalled: what memory holds of it now, with every
// version, or null while that loads.
export function formatShownMemory(
  shown: ShownItem,
  recalled: Recalled | null,
  isFailed: boolean,
): ShownMemory {
  const item = recalled?.items.find((candidate) => candidate.itemID === shown.id);
  const version = item?.history?.find((candidate) => candidate.version === shown.version);
  const id = item?.shortID ?? shown.id;

  if (recalled === null) {
    const text = isFailed ? 'Its text did not load.' : 'Loading…';

    return { line: `${id} · ${text}`, text };
  }

  if (item === undefined || version?.isRemoved === true) {
    return { line: `${id} · forgotten`, text: 'It is forgotten.' };
  }

  const text = version?.text ?? 'No words kept.';

  return { line: `${id} · ${formatFirstLine(text)}`, text };
}

const longestLine = 80;

function formatFirstLine(text: string): string {
  const line = text.split('\n', 1)[0] ?? '';
  const isClipped = line.length > longestLine || line.length < text.trimEnd().length;

  return isClipped ? `${line.slice(0, longestLine)}…` : line;
}
