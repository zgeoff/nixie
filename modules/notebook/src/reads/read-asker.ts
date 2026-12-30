import type { Actor, ReadTx } from '@heynixie/kernel';
import { requireReach } from '@heynixie/versions';
import type { HeldQuery } from '@heynixie/versions';
import type { NotebookOptions, NotebookScope } from '../types.ts';

// Whose notes an actor may read.
export async function readAsker(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'agents'>,
  actor: Pick<Actor, 'id'>,
): Promise<HeldQuery> {
  const reach = await requireReach(tx.wired, options.agents, actor);

  return { agents: options.agents, reach };
}
