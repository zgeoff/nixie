import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { MESSAGE_SOURCE_TYPE } from '../constants.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope, Provenance, VersionWriter } from '../types.ts';
import type { StoredBody } from './build-memory-items.ts';

// The owner's words: they wrote the version, or every source is a message of theirs, which they can
// check by opening it.
export async function readProvenance(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  writer: VersionWriter,
  sources: StoredBody['sources'],
): Promise<Provenance> {
  if (writer.byOwner) {
    return 'owner';
  }

  for (const source of sources) {
    const isOwn =
      source.type === MESSAGE_SOURCE_TYPE
        ? await parts.probeOwnMessage(tx.wired, tx.action, source.id)
        : false;

    if (!isOwn) {
      return 'untrusted';
    }
  }

  return sources.length === 0 ? 'untrusted' : 'owner';
}
