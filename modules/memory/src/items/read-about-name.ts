import type { ReadTx } from '@heynixie/kernel';
import type { HeldItem } from '@heynixie/versions';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope, MemorySubject } from '../types.ts';
import { readOtherAgentName } from './read-other-agent-name.ts';

// The name of the agent that a note about itself is about, when that is someone else than the reader,
// so nobody takes it for a note about themself. null for every other item.
export async function readAboutName(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'readAgentName'>,
  subject: MemorySubject,
  held: HeldItem,
): Promise<string | null> {
  if (subject !== 'self') {
    return null;
  }

  const name = await readOtherAgentName(tx, parts, held);

  return name;
}
