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

// The edit that a draft makes of the item, or null when nothing changed. New words go with every label,
// and a new label with the other labels, so what you saw is all yours once you save it.
export function buildMemoryEdit(
  item: MemoryItem,
  draft: MemoryDraft,
): InputOf<'memory.edit'> | null {
  const held = toMemoryDraft(item);
  const text = draft.text.trim();
  const gist = draft.gist.trim();
  const topic = draft.topic.trim();
  const triggers = listTriggers(draft.triggers);
  const hasNewText = text !== held.text;

  const hasNewLabels =
    gist !== held.gist || topic !== held.topic || triggers.join('\n') !== held.triggers;

  const edit = {
    ...(hasNewText ? { text } : {}),
    ...(hasNewText || hasNewLabels ? { gist, topic, triggers } : {}),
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
