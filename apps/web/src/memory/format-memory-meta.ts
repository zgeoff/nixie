import type { ContractOutputs } from '@heynixie/contract';
import { match } from 'ts-pattern';

type MemoryItem = ContractOutputs['memory']['read'];

// The facts about one memory item the owner judges it by, in the order they read best.
export function formatMemoryMeta(item: Omit<MemoryItem, 'history'>): string {
  const subject = match(item.subject)
    .with('owner', () => 'about you')
    .with('shared', () => 'about you both')
    .with('self', () => "nixie's self-note")
    .exhaustive();

  const provenance = item.provenance === 'owner' ? 'you wrote it' : 'nixie wrote it';
  const forgotten = item.sources.filter((source) => source.isForgotten).length;

  const sources =
    item.sources.length === 0
      ? null
      : `cites ${String(item.sources.length)} event${item.sources.length === 1 ? '' : 's'}${
          forgotten === 0 ? '' : `, ${String(forgotten)} forgotten`
        }`;

  return [
    item.shortID,
    item.state === 'retired' ? 'Retired' : null,
    item.isPinned ? 'Pinned' : null,
    subject,
    provenance,
    sources,
    `version ${String(item.version)}`,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}
