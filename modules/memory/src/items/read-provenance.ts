import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { MESSAGE_SOURCE_TYPE } from '../constants.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { Provenance, VersionWriter } from '../types.ts';
import type { StoredBody } from './build-memory-items.ts';

interface AskingTx {
  readonly wired: WiredRead;
  readonly action: Pick<ActionOrigin, 'cause'>;
}

type ProvenancePorts = Pick<MemoryParts, 'probeOwnMessage' | 'probeOutsideText'>;

// The owner's words: they wrote them, or every source is a message of theirs and the turn that saved
// them read nothing from outside.
export async function readProvenance(
  tx: AskingTx,
  parts: ProvenancePorts,
  writer: VersionWriter,
  sources: StoredBody['sources'],
): Promise<Provenance> {
  if (writer.byOwner) {
    return 'owner';
  }

  const bySources = await readSourcesProvenance(tx, parts, sources);

  return bySources === 'owner' && (await parts.probeOutsideText?.(tx.wired, tx.action)) === true
    ? 'untrusted'
    : bySources;
}

// The answer of the sources alone, which the owner can check by opening them.
export async function readSourcesProvenance(
  tx: AskingTx,
  parts: ProvenancePorts,
  sources: StoredBody['sources'],
): Promise<Provenance> {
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
