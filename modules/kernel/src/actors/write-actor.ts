import invariant from 'tiny-invariant';
import { isSystemActorID } from '../authoring/system-actor.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { Actor } from '../types.ts';

export async function writeActor(ktx: KernelWriteTx, actor: Actor): Promise<Actor> {
  invariant(
    actor.id !== '' && !isSystemActorID(actor.id),
    'the ID source supplies ordinary actor IDs',
  );

  await ktx.append({
    kind: 'kernel.actor-created',
    subject: { type: 'kernel.actor', id: actor.id },
    payload: { label: actor.label },
  });

  return actor;
}
