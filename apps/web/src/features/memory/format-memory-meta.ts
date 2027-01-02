import { match } from 'ts-pattern';
import type { MemoryItem } from './types.ts';

// The facts about one memory item the owner judges it by, in the order they read best.
export function formatMemoryMeta(item: Omit<MemoryItem, 'history'>): string {
  const forgotten = item.sources.filter((source) => source.isForgotten).length;

  const sources =
    item.sources.length === 0
      ? null
      : `${String(item.sources.length)} source${item.sources.length === 1 ? '' : 's'}${
          forgotten === 0 ? '' : `, ${String(forgotten)} forgotten`
        }`;

  return [
    item.shortID,
    item.state === 'retired' ? 'Retired' : null,
    formatMemorySubject(item.subject),
    formatOrigin(item),
    sources,
    item.usage,
    `version ${String(item.version)}`,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

// Who the words came from. A fact is from your own words when each source is a message of yours.
function formatOrigin(item: Pick<MemoryItem, 'provenance' | 'writtenBy'>): string {
  if (item.writtenBy === 'owner') {
    return 'you wrote it';
  }

  return item.provenance === 'owner' ? 'from your own words' : 'nixie wrote it';
}

export function formatMemorySubject(subject: MemoryItem['subject']): string {
  return match(subject)
    .with('owner', () => 'about you')
    .with('shared', () => 'about you both')
    .with('self', () => "nixie's self-note")
    .exhaustive();
}
