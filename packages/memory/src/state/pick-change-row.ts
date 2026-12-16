import type { EventEnvelope } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { ChangeRow, MemoryChange, MemoryEvent, Provenance } from '../types.ts';

// The change one memory event made, or null for an event that changes no item, such as a quote.
// A change is a notice when an actor other than the owner made it on this install: an imported
// change already happened elsewhere, and the lapse sweep names no provenance.
export function pickChangeRow(
  event: EventEnvelope,
  parsed: MemoryEvent,
  currentVersion: number | null,
): ChangeRow | null {
  const found = match(parsed)
    .returnType<{ change: MemoryChange; version: number | null } | null>()
    .with({ kind: 'memory.remembered' }, (matched) => ({
      change: 'remembered',
      version: matched.payload.version ?? 1,
    }))
    .with({ kind: 'memory.edited' }, (matched) => ({
      change: 'edited',
      version: matched.payload.version,
    }))
    .with({ kind: 'memory.retired' }, () => ({ change: 'retired', version: currentVersion }))
    .with({ kind: 'memory.restored' }, () => ({ change: 'restored', version: currentVersion }))
    .with({ kind: 'memory.pinned' }, (matched) => ({
      change: matched.payload.isPinned ? 'pinned' : 'unpinned',
      version: currentVersion,
    }))
    .with({ kind: 'memory.quoted' }, () => null)
    .exhaustive();

  if (found === null || found.version === null) {
    return null;
  }

  const provenance = pickProvenance(event.open?.['provenance']);
  const undoes = event.open?.['undoes'];

  return {
    eventID: event.eventID,
    itemID: event.subject.id,
    seq: event.seq,
    change: found.change,
    version: found.version,
    atMs: event.atMs,
    actorID: event.actorID,
    provenance,
    isNotice: event.origin === 'native' && provenance === 'untrusted',
    undoesEventID: typeof undoes === 'string' ? undoes : null,
  };
}

function pickProvenance(value: unknown): Provenance | null {
  return value === 'owner' || value === 'untrusted' ? value : null;
}
