import type { Actor, ReadTx } from '@heynixie/kernel';
import { requireReach } from '@heynixie/versions';
import type { HeldQuery } from '@heynixie/versions';
import type { MomentOptions, MomentScope } from '../types.ts';

export interface Asking<Input> {
  readonly actor: Pick<Actor, 'id'>;
  readonly input: Input;
}

// The input of an operation with whose moments its actor may read.
export async function readAsked<Input extends object>(
  tx: ReadTx<MomentScope>,
  options: Pick<MomentOptions, 'agents'>,
  asking: Asking<Input>,
): Promise<Input & { readonly asker: HeldQuery }> {
  const asker = await readAsker(tx, options, asking.actor);

  return { ...asking.input, asker };
}

// Whose moments an actor may read.
export async function readAsker(
  tx: ReadTx<MomentScope>,
  options: Pick<MomentOptions, 'agents'>,
  actor: Pick<Actor, 'id'>,
): Promise<HeldQuery> {
  const reach = await requireReach(tx.wired, options.agents, actor);

  return { agents: options.agents, reach };
}
