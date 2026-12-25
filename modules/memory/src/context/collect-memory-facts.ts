import { match } from 'ts-pattern';
import type { MemorySubject, RecalledItem } from '../types.ts';
import { formatSourceKinds } from './format-source-kinds.ts';

export interface MemoryView {
  // The user's day of a time, such as "8 May".
  readonly formatDay: (atMs: number) => string;

  // The user's configured name.
  readonly ownerName: string;

  // The thread that reads the item, and the one the user talks in.
  readonly threadID: string;
  readonly conversationThreadID: string;
}

// What nixie says of an item: its short ID and version, its days, whom it is about, who wrote it and
// what it came from.
export function collectMemoryFacts(
  item: RecalledItem,
  view: MemoryView,
): readonly (readonly [name: string, value: string])[] {
  const saved = view.formatDay(item.createdAtMs);
  const edited = view.formatDay(item.editedAtMs);
  const kinds = formatSourceKinds(item.sources.map((shown) => shown.source.type));

  return [
    ['id', item.shortID],
    ['version', String(item.version)],
    ['saved', saved],
    ...(saved === edited ? [] : [['edited', edited] as const]),
    ['about', pickSubjectLabel(item.subject, view.ownerName)],
    ['written-by', pickWriterLabel(item, view)],
    ...(kinds === null ? [] : [['from', kinds] as const]),
  ];
}

function pickSubjectLabel(subject: MemorySubject, ownerName: string): string {
  return match(subject)
    .with('owner', () => ownerName)
    .with('shared', () => `you and ${ownerName}`)
    .with('self', () => 'you')
    .exhaustive();
}

function pickWriterLabel(
  item: Pick<RecalledItem, 'writtenBy' | 'threadID'>,
  view: MemoryView,
): string {
  if (item.writtenBy === 'owner') {
    return view.ownerName;
  }

  const isOwn =
    item.threadID === null ||
    item.threadID === view.threadID ||
    item.threadID === view.conversationThreadID;

  return isOwn ? 'you' : 'a task';
}
