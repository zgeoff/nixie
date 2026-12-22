import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import type { Definitions } from './types.ts';

// A keyed digest, since the prompt may hold private words. It takes each tool's name, description and
// schema alone, so loading a tool never reads as a change to it.
export function buildDefinitionsDigest(
  tx: Pick<ReadTx<LoopScope>, 'fingerprint'>,
  definitions: Definitions,
): string {
  const tools = definitions.tools.map((tool) => [tool.name, tool.description, tool.inputSchema]);

  return tx.fingerprint(JSON.stringify([definitions.system, tools]));
}
