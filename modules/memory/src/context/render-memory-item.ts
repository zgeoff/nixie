import type { RecalledItem } from '../types.ts';
import { formatSourceKinds } from './format-source-kinds.ts';
import { renderWords } from './render-words.ts';

export interface MemoryView {
  // The user's day of a time, such as "8 May", and the whole time.
  readonly formatDay: (atMs: number) => string;
  readonly formatTime: (atMs: number) => string;

  // A fresh random ID for each pair of tags.
  readonly newFence: () => string;

  // The user's configured name.
  readonly ownerName: string;

  // The thread that reads the item, and the one the user talks in.
  readonly threadID: string;
  readonly conversationThreadID: string;
}

// One item as the assistant reads it: its words between two tags, then the line that says what it is,
// such as "mem_7k2p v2 · 3 May · edited 8 May · you noted it · from a message".
export function renderMemoryItem(item: RecalledItem, view: MemoryView): readonly string[] {
  const kinds = formatSourceKinds(item.sources);

  const facts = [
    `${item.shortID} v${item.version}`,
    formatDays(item, view),
    pickWriterLabel(item, view),
    ...(kinds === null ? [] : [`from ${kinds}`]),
  ];

  return [
    `- ${renderWords('memory-text', item.text, view.newFence())}`,
    `  ${facts.join(' · ')}`,
    ...(item.quote === undefined
      ? []
      : [`  How it came up: ${renderWords('memory-quote', item.quote, view.newFence())}`]),
  ];
}

function formatDays(
  item: Pick<RecalledItem, 'createdAtMs' | 'editedAtMs'>,
  view: MemoryView,
): string {
  const first = view.formatDay(item.createdAtMs);
  const current = view.formatDay(item.editedAtMs);

  return first === current ? first : `${first} · edited ${current}`;
}

function pickWriterLabel(
  item: Pick<RecalledItem, 'writtenBy' | 'threadID'>,
  view: MemoryView,
): string {
  if (item.writtenBy === 'owner') {
    return `${view.ownerName} wrote it`;
  }

  const isOwn =
    item.threadID === null ||
    item.threadID === view.threadID ||
    item.threadID === view.conversationThreadID;

  return isOwn ? 'you noted it' : 'a task noted it';
}
