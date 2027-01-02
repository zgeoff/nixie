import type { InputOf } from '@heynixie/contract';
import { toLocalTime } from './to-local-time.ts';
import type { MemoryItem } from './types.ts';

export interface MemoryDraft {
  readonly text: string;
  readonly gist: string;
  readonly topic: string;

  // one phrase on each line
  readonly triggers: string;

  // as the browser's time input holds it, or empty for no end
  readonly until: string;
}

export function toMemoryDraft(item: MemoryItem): MemoryDraft {
  return {
    text: item.text,
    gist: item.gist,
    topic: item.topic,
    triggers: item.triggers.join('\n'),
    until: toLocalTime(item.untilMs),
  };
}

// The edit that a draft makes of the item, with the fields that changed alone, or null when none did.
export function buildMemoryEdit(
  item: MemoryItem,
  draft: MemoryDraft,
): InputOf<'memory.edit'> | null {
  const held = toMemoryDraft(item);
  const triggers = listTriggers(draft.triggers);

  const edit = {
    ...(draft.text.trim() === held.text ? {} : { text: draft.text.trim() }),
    ...(draft.gist.trim() === held.gist ? {} : { gist: draft.gist.trim() }),
    ...(draft.topic.trim() === held.topic ? {} : { topic: draft.topic.trim() }),
    ...(draft.triggers === held.triggers || triggers.join('\n') === held.triggers
      ? {}
      : { triggers }),
    ...(draft.until === held.until
      ? {}
      : { until: draft.until === '' ? null : new Date(draft.until).getTime() }),
  };

  return Object.keys(edit).length === 0
    ? null
    : { itemID: item.itemID, version: item.version, ...edit };
}

function listTriggers(lines: string): string[] {
  return lines
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
