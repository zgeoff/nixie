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
// such as "mem_7k2p v2 · 3 May · edited 8 May · you noted it · from a message · Robin approved".
export function renderMemoryItem(item: RecalledItem, view: MemoryView): readonly string[] {
  const kinds = formatSourceKinds(item.sources);

  const facts = [
    `${item.shortID} v${item.version}`,
    formatDays(item, view),
    pickWriterLabel(item, view),
    ...(kinds === null ? [] : [`from ${kinds}`]),
    ...(item.isApproved ? [`${view.ownerName} approved`] : []),
  ];

  return [
    `- ${renderWords('memory-text', item.text, view.newFence())}${formatLinkCounts(item)}`,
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

// The notes that argue with the item, such as " (disputed by 1 note · superseded by 2 notes)".
function formatLinkCounts(item: Pick<RecalledItem, 'linkCounts'>): string {
  const counts = [
    { verb: 'disputed', count: item.linkCounts?.disputes ?? 0 },
    { verb: 'superseded', count: item.linkCounts?.supersedes ?? 0 },
  ].filter((entry) => entry.count > 0);

  const words = counts.map(
    (entry) => `${entry.verb} by ${entry.count} ${entry.count === 1 ? 'note' : 'notes'}`,
  );

  return words.length === 0 ? '' : ` (${words.join(' · ')})`;
}
