import { refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { MOMENT_TYPE } from '../constants.ts';
import type { MomentRefusal } from '../operations/moment-refusal.ts';
import type { KeptMoment } from '../state/build-moment-items.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { readHiddenThreads } from './read-hidden-threads.ts';
import { toMomentReader } from './to-moment-reader.ts';

export interface Refused {
  readonly kind: 'refused';
  readonly refusal: MomentRefusal;
}

export type MomentLookup = { readonly kind: 'found'; readonly moment: KeptMoment } | Refused;

export interface MomentTarget {
  readonly momentID: string;

  // The version that a change was made from. Left out, any will do.
  readonly version?: number;
}

// The moment at its current version, or why a change can't start from it. A moment that the action
// may not reach is not found, whatever its version or state. The action is null for a card's
// sentence, which is written once the check let the action by.
export async function readChangeableMoment(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items' | 'options'>,
  target: MomentTarget,
  action: ActionOrigin | null,
): Promise<MomentLookup> {
  const isHidden =
    action === null ? false : await probeHiddenMoment(tx, parts, action, target.momentID);

  if (isHidden) {
    return refuse({ kind: 'not-found' });
  }

  const read = await parts.items.read(tx, { type: MOMENT_TYPE, id: target.momentID });

  return match(read)
    .returnType<MomentLookup>()
    .with({ kind: 'missing' }, { kind: 'forgotten' }, () => refuse({ kind: 'not-found' }))
    .with({ kind: 'damaged' }, () => refuse({ kind: 'damaged' }))
    .with({ kind: 'found' }, (found) =>
      target.version === undefined || target.version === found.item.version
        ? { kind: 'found', moment: found.item }
        : refuse({ kind: 'stale', version: found.item.version }),
    )
    .exhaustive();
}

async function probeHiddenMoment(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'options'>,
  action: ActionOrigin,
  momentID: string,
): Promise<boolean> {
  const stretch = await tx.db
    .selectFrom('moments_stretches')
    .select('thread_id')
    .where('moment_id', '=', momentID)
    .executeTakeFirst();

  if (stretch === undefined) {
    return false;
  }

  const reader = toMomentReader(action);

  const hidden = await readHiddenThreads(tx.wired, parts.options, reader, [stretch.thread_id]);

  return hidden.length > 0;
}
