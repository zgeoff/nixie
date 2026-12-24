import { match } from 'ts-pattern';
import type { MemorySubject, RecalledItem } from '../types.ts';
import { formatSourceKinds } from './format-source-kinds.ts';

export interface MemoryLineView {
  // The user's day of a time, such as "8 May".
  readonly formatDay: (atMs: number) => string;

  // The user's configured name.
  readonly ownerName: string;

  // The thread that reads the line, and the one the user talks in.
  readonly threadID: string;
  readonly conversationThreadID: string;
}

// One item as the assistant reads it, such as:
// [mem_7k2p v2 · 3 May · edited 8 May, about Robin, you noted it, from a message] The library …
export function formatMemoryLine(item: RecalledItem, view: MemoryLineView): string {
  const first = view.formatDay(item.createdAtMs);
  const current = view.formatDay(item.editedAtMs);
  const days = first === current ? first : `${first} · edited ${current}`;
  const kinds = formatSourceKinds(item.sources.map((shown) => shown.source.type));

  const facts = [
    `${item.shortID} v${item.version} · ${days}`,
    pickSubjectLabel(item.subject, view.ownerName),
    pickWriterLabel(item, view),
    ...(kinds === null ? [] : [`from ${kinds}`]),
  ].join(', ');

  const quote =
    item.quote === undefined ? '' : ` It came with this quote: ${JSON.stringify(item.quote)}`;

  // One item is one line, so its words can't pass for another item or a heading.
  const text = item.text.replaceAll(/\s*[[\p{Cc}\p{Zl}\p{Zp}]--\t]\s*/gv, ' / ');

  return `[${facts}] ${text}${quote}`;
}

function pickSubjectLabel(subject: MemorySubject, ownerName: string): string {
  return match(subject)
    .with('owner', () => `about ${ownerName}`)
    .with('shared', () => 'shared')
    .with('self', () => 'about you')
    .exhaustive();
}

function pickWriterLabel(
  item: Pick<RecalledItem, 'writtenBy' | 'threadID'>,
  view: MemoryLineView,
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
