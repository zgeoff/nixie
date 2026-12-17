import type { EventEnvelope } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { VersionsContext, VersionsReader } from '../tx/types.ts';
import type { VersionsResult } from '../types.ts';
import { readVersioned } from './read-versioned.ts';

// Reads the item back after its change, which the projection wrote in the same transaction.
export async function readApplied<Body>(
  reader: VersionsReader,
  context: VersionsContext<Body>,
  envelope: EventEnvelope,
): Promise<VersionsResult<Body>> {
  const read = await readVersioned(reader, context, envelope.subject.id, null);

  invariant(read.kind === 'found', () => `versions could not read back change ${envelope.eventID}`);

  return { kind: 'applied', item: read.item, changeID: envelope.eventID };
}
