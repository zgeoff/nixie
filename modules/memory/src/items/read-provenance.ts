import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { MESSAGE_SOURCE_TYPE } from '../constants.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { Provenance, VersionWriter } from '../types.ts';
import type { StoredBody } from './build-memory-items.ts';

export interface ProvenanceTx {
  readonly wired: WiredRead;
  readonly action: Pick<ActionOrigin, 'cause'>;
}

// The owner's words: they wrote the version, or every source is a message of theirs and nothing that
// came in as the asking turn began was anybody else's.
export async function readProvenance(
  tx: ProvenanceTx,
  parts: Pick<MemoryParts, 'probeOwnMessage' | 'probeOwnTurn'>,
  writer: Pick<VersionWriter, 'byOwner'>,
  sources: StoredBody['sources'],
): Promise<Provenance> {
  if (writer.byOwner) {
    return 'owner';
  }

  if (sources.length === 0) {
    return 'untrusted';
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

  const isOwnTurn = await parts.probeOwnTurn(tx.wired, tx.action);

  return isOwnTurn ? 'owner' : 'untrusted';
}
